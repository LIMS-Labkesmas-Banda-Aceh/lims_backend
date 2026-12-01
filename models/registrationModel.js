const prisma = require("../config/prisma");
const moment = require("moment");
const MasterModel = require("./masterModel");

const RegistrationModel = {
  async generateNoReg() {
    const datePart = moment().format("YYYYMMDD");

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date();
    endOfDay.setHours(23, 59, 59, 999);

    const cnt = await prisma.registrations.count({
      where: {
        created_at: { gte: startOfDay, lte: endOfDay },
      },
    });

    return `REG-${datePart}-${String(cnt + 1).padStart(3, "0")}`;
  },

  async getAll() {
    const clinicalRows = await prisma.registrations.findMany({
      include: {
        kesling_detail: true,
        registration_tests: true,
        mikrobiologi_detail: true,
        registration_details: {
          include: {
            master_pemeriksaan: {
              select: {
                nama_pemeriksaan: true,
                instalasi_id: true,
              },
            },
          },
        },
      },
      orderBy: { created_at: "desc" },
    });

    return clinicalRows.map((r) => {
      let derivedInstalasiId = null;
      if (r.registration_details && r.registration_details.length > 0) {
        derivedInstalasiId =
          r.registration_details[0].master_pemeriksaan?.instalasi_id || null;
      }

      return {
        ...r,
        instalasi_id: r.instalasi_id || derivedInstalasiId,
        total_biaya: Number(r.total_biaya || 0),
        tests: r.registration_tests || [],

        // Refleksi kolom WA (mencegah undefined di Log Table)
        wa_reg_status: r.wa_reg_status || "pending",
        wa_reg_sent_at: r.wa_reg_sent_at || null,
        wa_lhu_status: r.wa_lhu_status || "pending",
        wa_lhu_sent_at: r.wa_lhu_sent_at || null,
        wa_sent_count: r.wa_sent_count || 0,
        last_wa_sent_at: r.last_wa_sent_at || null,
      };
    });
  },

  async getNextSampleSeq() {
    const currentYear = new Date().getFullYear();
    const startOfYear = new Date(currentYear, 0, 1);
    const endOfYear = new Date(currentYear, 11, 31, 23, 59, 59, 999);

    const lastRecord = await prisma.registrations.findFirst({
      where: { created_at: { gte: startOfYear, lte: endOfYear } },
      orderBy: { last_sample_seq: "desc" },
      select: { last_sample_seq: true, no_sampel_lab: true },
    });

    if (lastRecord) {
      return {
        next_seq: (lastRecord.last_sample_seq || 0) + 1,
        last_sample_string:
          lastRecord.no_sampel_lab || "Belum ada data di tahun ini",
      };
    } else {
      return { next_seq: 1, last_sample_string: "Belum ada data registrasi" };
    }
  },

  async getNextRekamMedik() {
    const result = await prisma.$queryRaw`
            SELECT no_rekam_medik 
            FROM registrations 
            WHERE no_rekam_medik REGEXP '^[0-9]+$' 
            ORDER BY CAST(no_rekam_medik AS UNSIGNED) DESC 
            LIMIT 1
        `;

    if (result.length > 0 && result[0].no_rekam_medik) {
      const lastRmStr = result[0].no_rekam_medik;
      const nextRmNum = parseInt(lastRmStr, 10) + 1;
      return {
        last_rm: lastRmStr,
        next_rm: nextRmNum
          .toString()
          .padStart(Math.max(lastRmStr.length, 5), "0"),
      };
    }
    return { last_rm: "-", next_rm: "00001" };
  },

  async findById(id) {
    const registration = await prisma.registrations.findUnique({
      where: { id: Number(id) },
      include: {
        kesling_detail: true,
        mikrobiologi_detail: true,
        registration_details: {
          include: {
            master_pemeriksaan: { select: { nama_pemeriksaan: true } },
          },
        },
      },
    });

    if (!registration) return null;

    registration.total_biaya = Number(registration.total_biaya);
    registration.details = registration.registration_details.map((rd) => ({
      ...rd,
      harga_saat_ini: Number(rd.harga_saat_ini),
      nama_pemeriksaan: rd.master_pemeriksaan?.nama_pemeriksaan,
    }));
    delete registration.registration_details;

    return registration;
  },

  async checkSampleAvailability(no_sampel_string, excludeId = null) {
    if (!no_sampel_string) return true;

    const samples = no_sampel_string
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (samples.length === 0) return true;

    for (const sample of samples) {
      const conditions = [
        { no_sampel_lab: sample },
        { no_sampel_lab: { startsWith: `${sample}, ` } },
        { no_sampel_lab: { contains: `, ${sample}, ` } },
        { no_sampel_lab: { endsWith: `, ${sample}` } },
      ];

      const whereClause = excludeId
        ? { AND: [{ id: { not: Number(excludeId) } }, { OR: conditions }] }
        : { OR: conditions };

      const count = await prisma.registrations.count({ where: whereClause });
      if (count > 0) return false;
    }
    return true;
  },

  async getLastInvoice() {
    const year = new Date().getFullYear();
    const rows = await prisma.$queryRaw`
            SELECT no_invoice 
            FROM registrations 
            WHERE no_invoice IS NOT NULL 
              AND no_invoice != '' 
              AND no_invoice LIKE '%/690798/PNBP/%' 
              AND YEAR(created_at) = ${year}
            ORDER BY 
                CAST(SUBSTRING_INDEX(no_invoice, '/', 1) AS UNSIGNED) DESC,
                id DESC 
            LIMIT 1
        `;
    return rows.length > 0 ? rows[0].no_invoice : null;
  },

  async getLabQueue(userRoles = [], instalasiId = null) {
    const rolesList = Array.isArray(userRoles) ? userRoles : [userRoles];

    const whereClause = {
      status: { notIn: ["terdaftar", "proses_sampling"] },
    };

    if (rolesList.includes("lab") && !rolesList.includes("admin")) {
      whereClause.registration_details = {
        some: {
          master_pemeriksaan: { instalasi_id: Number(instalasiId) || 0 },
        },
      };
    }

    const rows = await prisma.registrations.findMany({
      where: whereClause,
      orderBy: { created_at: "asc" },
    });

    return rows.map((r) => ({ ...r, total_biaya: Number(r.total_biaya) }));
  },

  async setPemeriksa(id, pemeriksaName) {
    return await prisma.registrations.update({
      where: { id: Number(id) },
      data: { pemeriksa: pemeriksaName, updated_at: new Date() },
    });
  },

  async findLastPatientByNik(nik) {
    return await prisma.registrations.findFirst({
      where: { nik },
      select: {
        nama_pasien: true,
        tgl_lahir: true,
        jenis_kelamin: true,
        alamat: true,
        no_kontak: true,
        no_rekam_medik: true,
      },
      orderBy: { created_at: "desc" },
    });
  },

  async findLastPatientByRm(no_rekam_medik) {
    return await prisma.registrations.findFirst({
      where: { no_rekam_medik },
      select: {
        nama_pasien: true,
        tgl_lahir: true,
        jenis_kelamin: true,
        alamat: true,
        no_kontak: true,
        nik: true,
      },
      orderBy: { created_at: "desc" },
    });
  },

  async create(data) {
    const { items } = data;

    if (!data.no_sampel_lab || data.no_sampel_lab.trim() === "") {
      throw new Error("Nomor Sampel Lab wajib diisi!");
    }
    const no_sampel_lab = data.no_sampel_lab.trim().toUpperCase();

    const isAvailable = await this.checkSampleAvailability(no_sampel_lab);
    if (!isAvailable) {
      throw new Error(`Nomor Sampel "${no_sampel_lab}" sudah digunakan.`);
    }

    let max_seq = 0;
    const samples = no_sampel_lab.split(",").map((s) => s.trim());
    for (const s of samples) {
      const parts = s.split(" ");
      if (parts.length >= 3) {
        const seqNum = parseInt(parts[parts.length - 3], 10);
        if (!isNaN(seqNum) && seqNum > max_seq) max_seq = seqNum;
      }
    }

    const no_reg = await this.generateNoReg();

    const parseDate = (dateStr) => {
      if (!dateStr) return null;
      const m = moment(dateStr);
      return m.isValid() ? m.toDate() : null;
    };

    const serverTime = new Date();
    let total_biaya = 0;
    let validItems = [];

    //  setting status pembayaran initial
    let initialStatusPembayaran = "belum_bayar";
    if (data.status_pembayaran === "gratis") {
      initialStatusPembayaran = "gratis";
    } else if (data.status_pembayaran === "sudah_bayar") {
      initialStatusPembayaran = "sudah_bayar";
    }

    if (items && items.length > 0) {
      const uniqueIds = [...new Set(items.map((i) => i.id))];
      const masterData = await MasterModel.getPemeriksaanByIds(uniqueIds);

      validItems = items
        .map((reqItem) => {
          const master = masterData.find((m) => m.id == reqItem.id);
          if (!master) return null;
          return { ...master, qty: reqItem.qty || 1 };
        })
        .filter(Boolean);

      if (initialStatusPembayaran !== "gratis") {
        total_biaya = validItems.reduce(
          (sum, item) => sum + Number(item.harga) * item.qty,
          0,
        );
      }
    }

    return await prisma.$transaction(async (tx) => {
      const jenis_pemeriksaan_str = validItems
        .map((i) => `${i.nama_pemeriksaan} (${i.qty})`)
        .join(", ");

      const reg = await tx.registrations.create({
        data: {
          dokter: data.dokter || null,
          alamat_dokter: data.alamat_dokter || null,
          no_rekam_medik: data.no_rekam_medik || null,
          nama_pasien: data.nama_pasien,
          tgl_lahir: parseDate(data.tgl_lahir),
          umur: data.umur || null,
          jenis_kelamin: data.jenis_kelamin || "L",
          nik: data.nik || null,
          alamat: data.alamat || null,
          no_kontak: data.no_kontak || null,
          asal_sampel: data.asal_sampel || null,
          pengirim_instansi: data.pengirim_instansi || null,
          tgl_daftar: serverTime,
          waktu_daftar: serverTime,
          tgl_pengambilan: parseDate(data.tgl_pengambilan),
          no_sampel_lab: no_sampel_lab,
          petugas_input: data.petugas_input || null,
          kode_ins: data.kode_ins || null,
          jenis_pemeriksaan: jenis_pemeriksaan_str,
          total_biaya: total_biaya,
          no_reg: no_reg,
          catatan_tambahan: data.catatan_tambahan || null,
          status: "terdaftar",
          status_pembayaran: initialStatusPembayaran,
          last_sample_seq: max_seq,
          jenis_spesimen: data.jenis_spesimen || null,
          kondisi_sampel: data.kondisi_sampel || null,

          wa_reg_status: "pending",
          wa_lhu_status: "pending",
          wa_sent_count: 0,
        },
      });

      if (data.is_mikrobiologi || data.kabupaten_kota) {
        await tx.registration_mikrobiologi_details.create({
          data: {
            registration_id: reg.id,
            kabupaten_kota: data.kabupaten_kota || null,
            jenis_sampel: data.jenis_spesimen || null,
            merk_reagen: data.merk_reagen || null,
          },
        });
      }

      if (validItems.length > 0) {
        for (const item of validItems) {
          let testParameters = [];
          let headerPemeriksaanName = item.nama_pemeriksaan;

          const dbParams = await tx.master_pemeriksaan_parameters.findMany({
            where: { master_pemeriksaan_id: Number(item.id) },
            orderBy: { urutan: "asc" },
          });

          if (dbParams && dbParams.length > 0) {
            testParameters = dbParams.map((p) => ({
              parameter_name: p.parameter_name,
              satuan: p.satuan,
              nilai_rujukan: p.nilai_rujukan,
              deskripsi_rujukan: p.deskripsi_rujukan,
              metode: p.metode,
            }));
          } else {
            const cleanInput = item.nama_pemeriksaan
              .toLowerCase()
              .replace(/[^a-z0-9]/g, "");

            const allPackageParams =
              await tx.master_pemeriksaan_parameters.findMany({
                include: { master_pemeriksaan: true },
              });

            const matchedParent = allPackageParams.find((p) => {
              const cleanParam = p.parameter_name
                .toLowerCase()
                .replace(/[^a-z0-9]/g, "");
              return (
                cleanInput.includes(cleanParam) ||
                cleanParam.includes(cleanInput)
              );
            });

            if (matchedParent && matchedParent.master_pemeriksaan) {
              headerPemeriksaanName =
                matchedParent.master_pemeriksaan.nama_pemeriksaan;
            }

            testParameters.push({
              parameter_name: item.nama_pemeriksaan,
              satuan: item.satuan,
              nilai_rujukan: item.nilai_rujukan,
              deskripsi_rujukan: item.deskripsi_rujukan,
              metode: item.metode,
            });
          }

          for (let i = 0; i < item.qty; i++) {
            await tx.registration_details.create({
              data: {
                registration_id: reg.id,
                pemeriksaan_id: Number(item.id),
                harga_saat_ini: item.harga,
              },
            });

            for (const param of testParameters) {
              const finalParamName =
                item.qty > 1
                  ? `${param.parameter_name} #${i + 1}`
                  : param.parameter_name;
              await tx.registration_tests.create({
                data: {
                  registration_id: reg.id,
                  pemeriksaan_name: headerPemeriksaanName,
                  parameter_name: finalParamName,
                  satuan: param.satuan || null,
                  nilai_rujukan: param.nilai_rujukan || null,
                  deskripsi_rujukan:
                    param.deskripsi_rujukan || item.deskripsi_rujukan || null,
                  metode: param.metode || null,
                  status: "pending",
                },
              });
            }
          }
        }
      }

      return { id: reg.id, no_reg: no_reg };
    });
  },

  async createKeslingBulk(data) {
    const {
      items,
      jumlah_sampel = 1,
      start_seq,
      kategori_kesling, // 'PPC' | 'NON_PPC'
      jenis_sampel,
      kabupaten_kota,
      titik_sampling,
      petugas_sampling,
      kode_sampel_instalasi = "KL",
    } = data;

    const totalBottles = Math.max(1, parseInt(jumlah_sampel, 10) || 1);
    const startNumber = parseInt(start_seq, 10);

    if (!startNumber || isNaN(startNumber)) {
      throw new Error("Start Nomor Urut Sampel wajib diisi dan berupa angka!");
    }

    const bulan = new Date().getMonth() + 1;
    const tahun = new Date().getFullYear();

    // Validasi ketersediaan seluruh nomor sampel sebelum insert
    const generatedSampleNumbers = [];
    for (let i = 0; i < totalBottles; i++) {
      const currentSeq = startNumber + i;
      const sampleStr =
        `${kode_sampel_instalasi} ${currentSeq} ${bulan} ${tahun}`.toUpperCase();
      const isAvailable = await this.checkSampleAvailability(sampleStr);
      if (!isAvailable) {
        throw new Error(
          `Nomor Sampel "${sampleStr}" bentrok / sudah digunakan di database.`,
        );
      }
      generatedSampleNumbers.push({ seq: currentSeq, sampleStr });
    }

    const parseDate = (dateStr) => {
      if (!dateStr) return null;
      const m = moment(dateStr);
      return m.isValid() ? m.toDate() : null;
    };

    const serverTime = new Date();
    let total_biaya_per_sampel = 0;
    let validItems = [];

    const statusBayarNormalized = (data.status_pembayaran || "")
      .toString()
      .toLowerCase();
    let initialStatusPembayaran = "belum_bayar";
    if (statusBayarNormalized === "gratis") {
      initialStatusPembayaran = "gratis";
    } else if (
      statusBayarNormalized === "sudah_bayar" ||
      statusBayarNormalized === "lunas"
    ) {
      initialStatusPembayaran = "sudah_bayar";
    }

    if (items && items.length > 0) {
      const uniqueIds = [...new Set(items.map((i) => i.id))];
      const masterData = await MasterModel.getPemeriksaanByIds(uniqueIds);

      validItems = items
        .map((reqItem) => {
          const master = masterData.find((m) => m.id == reqItem.id);
          if (!master) return null;
          return { ...master, qty: reqItem.qty || 1 };
        })
        .filter(Boolean);

      if (initialStatusPembayaran !== "gratis") {
        total_biaya_per_sampel = validItems.reduce(
          (sum, item) => sum + Number(item.harga) * item.qty,
          0,
        );
      }
    }

    const createdRecords = [];

    await prisma.$transaction(async (tx) => {
      const jenis_pemeriksaan_str = validItems
        .map((i) => `${i.nama_pemeriksaan} (${i.qty})`)
        .join(", ");

      const datePart = moment().format("YYYYMMDD");
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);
      let dailyCount = await tx.registrations.count({
        where: { created_at: { gte: startOfDay, lte: endOfDay } },
      });

      for (let i = 0; i < totalBottles; i++) {
        dailyCount += 1;
        const no_reg = `REG-${datePart}-${String(dailyCount).padStart(3, "0")}`;
        const { seq, sampleStr } = generatedSampleNumbers[i];

        const namaPelangganFinal =
          totalBottles > 1
            ? `${data.nama_pasien} (Sampel #${i + 1})`
            : data.nama_pasien;

        const reg = await tx.registrations.create({
          data: {
            nama_pasien: namaPelangganFinal,
            alamat: data.alamat || null,
            no_kontak: data.no_kontak || null,
            asal_sampel: kategori_kesling,
            pengirim_instansi: data.pengirim_instansi || null,
            tgl_daftar: serverTime,
            waktu_daftar: serverTime,
            tgl_pengambilan: parseDate(data.tgl_pengambilan),
            waktu_sampling: parseDate(data.tgl_pengambilan),
            petugas_sampling: petugas_sampling || null,
            kondisi_sampel: data.kondisi_sampel || null,
            jenis_spesimen: jenis_sampel || null,
            no_sampel_lab: sampleStr,
            petugas_input: data.petugas_input || null,
            kode_ins: kode_sampel_instalasi,
            jenis_pemeriksaan: jenis_pemeriksaan_str,
            total_biaya: total_biaya_per_sampel,
            no_reg: no_reg,
            catatan_tambahan: data.catatan_tambahan || null,
            status: "terdaftar",
            status_pembayaran: initialStatusPembayaran,
            last_sample_seq: seq,
            wa_reg_status: "pending",
            wa_lhu_status: "pending",
            wa_sent_count: 0,
          },
        });

        await tx.registration_kesling_details.create({
          data: {
            registration_id: reg.id,
            kategori_kesling: kategori_kesling,
            jenis_sampel: jenis_sampel || null,
            kabupaten_kota: kabupaten_kota || null,
            titik_sampling: titik_sampling || null,
            petugas_sampling: petugas_sampling || null,
          },
        });

        if (validItems.length > 0) {
          for (const item of validItems) {
            let testParameters = [];
            const headerPemeriksaanName = item.nama_pemeriksaan;

            const dbParams = await tx.master_pemeriksaan_parameters.findMany({
              where: { master_pemeriksaan_id: Number(item.id) },
              orderBy: { urutan: "asc" },
            });

            if (dbParams && dbParams.length > 0) {
              testParameters = dbParams.map((p) => ({
                parameter_name: p.parameter_name,
                satuan: p.satuan,
                nilai_rujukan: p.nilai_rujukan,
                deskripsi_rujukan: p.deskripsi_rujukan,
                metode: p.metode,
              }));
            } else {
              testParameters.push({
                parameter_name: item.nama_pemeriksaan,
                satuan: item.satuan,
                nilai_rujukan: item.nilai_rujukan,
                deskripsi_rujukan: item.deskripsi_rujukan,
                metode: item.metode,
              });
            }

            for (let q = 0; q < item.qty; q++) {
              await tx.registration_details.create({
                data: {
                  registration_id: reg.id,
                  pemeriksaan_id: Number(item.id),
                  harga_saat_ini: item.harga,
                },
              });

              for (const param of testParameters) {
                const finalParamName =
                  item.qty > 1
                    ? `${param.parameter_name} #${q + 1}`
                    : param.parameter_name;

                await tx.registration_tests.create({
                  data: {
                    registration_id: reg.id,
                    pemeriksaan_name: headerPemeriksaanName,
                    parameter_name: finalParamName,
                    satuan: param.satuan || null,
                    nilai_rujukan: param.nilai_rujukan || null,
                    deskripsi_rujukan:
                      param.deskripsi_rujukan || item.deskripsi_rujukan || null,
                    metode: param.metode || null,
                    status: "pending",
                  },
                });
              }
            }
          }
        }

        createdRecords.push({
          id: reg.id,
          no_reg: reg.no_reg,
          no_sampel_lab: reg.no_sampel_lab,
          total_biaya: Number(reg.total_biaya),
        });
      }
    });

    return createdRecords;
  },

  async update(id, data) {
    const { items, pemeriksaan_ids, ...fieldData } = data;

    const parseDate = (dateStr) => {
      if (!dateStr) return null;
      const m = moment(dateStr);
      return m.isValid() ? m.toDate() : null;
    };

    if (data.no_sampel_lab) {
      const no_sampel_clean = data.no_sampel_lab.trim().toUpperCase();
      const isAvailable = await this.checkSampleAvailability(
        no_sampel_clean,
        id,
      );

      if (!isAvailable)
        throw new Error(`Nomor Sampel "${no_sampel_clean}" sudah digunakan.`);
      data.no_sampel_lab = no_sampel_clean;

      let max_seq = 0;
      const samples = no_sampel_clean.split(",").map((s) => s.trim());
      for (const s of samples) {
        const parts = s.split(" ");
        if (parts.length >= 3) {
          const seqNum = parseInt(parts[parts.length - 3], 10);
          if (!isNaN(seqNum) && seqNum > max_seq) max_seq = seqNum;
        }
      }
      fieldData.last_sample_seq = max_seq;
    }

    try {
      return await prisma.$transaction(async (tx) => {
        let itemsToProcess = items;
        if (!itemsToProcess && pemeriksaan_ids) {
          itemsToProcess = pemeriksaan_ids.map((pid) => ({ id: pid, qty: 1 }));
        }

        if (itemsToProcess && Array.isArray(itemsToProcess)) {
          const existingTests = await tx.registration_tests.findMany({
            where: { registration_id: Number(id) },
          });
          const resultsMap = new Map();
          existingTests.forEach((test) => {
            if (test.nilai !== null || test.status === "completed") {
              resultsMap.set(test.parameter_name, test);
            }
          });

          const uniqueIds = [...new Set(itemsToProcess.map((i) => i.id))];
          const masterData = await MasterModel.getPemeriksaanByIds(uniqueIds);

          let validItems = itemsToProcess
            .map((reqItem) => {
              const master = masterData.find((m) => m.id == reqItem.id);
              if (!master) return null;
              return { ...master, qty: reqItem.qty || 1 };
            })
            .filter(Boolean);

          let calculatedTotal = validItems.reduce(
            (sum, item) => sum + Number(item.harga) * item.qty,
            0,
          );
          if ((fieldData.status_pembayaran || "belum_bayar") === "gratis")
            calculatedTotal = 0;

          fieldData.total_biaya = calculatedTotal;
          fieldData.jenis_pemeriksaan = validItems
            .map((i) => `${i.nama_pemeriksaan} (${i.qty})`)
            .join(", ");

          await tx.registration_details.deleteMany({
            where: { registration_id: Number(id) },
          });
          await tx.registration_tests.deleteMany({
            where: { registration_id: Number(id) },
          });

          if (validItems.length > 0) {
            for (const item of validItems) {
              let testParameters = [];
              let headerPemeriksaanName = item.nama_pemeriksaan;

              const dbParams = await tx.master_pemeriksaan_parameters.findMany({
                where: { master_pemeriksaan_id: Number(item.id) },
                orderBy: { urutan: "asc" },
              });

              if (dbParams && dbParams.length > 0) {
                testParameters = dbParams.map((p) => ({
                  parameter_name: p.parameter_name,
                  satuan: p.satuan,
                  nilai_rujukan: p.nilai_rujukan,
                  deskripsi_rujukan: p.deskripsi_rujukan,
                  metode: p.metode,
                }));
              } else {
                const cleanInput = item.nama_pemeriksaan
                  .toLowerCase()
                  .replace(/[^a-z0-9]/g, "");

                const allPackageParams =
                  await tx.master_pemeriksaan_parameters.findMany({
                    include: { master_pemeriksaan: true },
                  });

                const matchedParent = allPackageParams.find((p) => {
                  const cleanParam = p.parameter_name
                    .toLowerCase()
                    .replace(/[^a-z0-9]/g, "");
                  return (
                    cleanInput.includes(cleanParam) ||
                    cleanParam.includes(cleanInput)
                  );
                });

                if (matchedParent && matchedParent.master_pemeriksaan) {
                  headerPemeriksaanName =
                    matchedParent.master_pemeriksaan.nama_pemeriksaan;
                }

                testParameters.push({
                  parameter_name: item.nama_pemeriksaan,
                  satuan: item.satuan,
                  nilai_rujukan: item.nilai_rujukan,
                  deskripsi_rujukan: item.deskripsi_rujukan,
                  metode: item.metode,
                });
              }

              for (let i = 0; i < item.qty; i++) {
                await tx.registration_details.create({
                  data: {
                    registration_id: Number(id),
                    pemeriksaan_id: Number(item.id),
                    harga_saat_ini: item.harga,
                  },
                });

                for (const param of testParameters) {
                  const finalParamName =
                    item.qty > 1
                      ? `${param.parameter_name} #${i + 1}`
                      : param.parameter_name;
                  const previousData = resultsMap.get(finalParamName);

                  await tx.registration_tests.create({
                    data: {
                      registration_id: Number(id),
                      pemeriksaan_name: headerPemeriksaanName,
                      parameter_name: finalParamName,
                      satuan: param.satuan || null,
                      nilai_rujukan: param.nilai_rujukan || null,
                      deskripsi_rujukan: param.deskripsi_rujukan || null,
                      metode: param.metode || null,
                      status: previousData ? previousData.status : "pending",
                      nilai: previousData ? previousData.nilai : null,
                      validation_status: previousData
                        ? previousData.validation_status
                        : "pending",
                      validated_by: previousData
                        ? previousData.validated_by
                        : null,
                      validation_note: previousData
                        ? previousData.validation_note
                        : null,
                      validated_at: previousData
                        ? previousData.validated_at
                        : null,
                    },
                  });
                }
              }
            }
          }
        }

        const ALLOWED_FIELDS = [
          "dokter",
          "alamat_dokter",
          "no_rekam_medik",
          "nama_pasien",
          "tgl_lahir",
          "umur",
          "jenis_kelamin",
          "nik",
          "alamat",
          "no_kontak",
          "asal_sampel",
          "pengirim_instansi",
          "tgl_daftar",
          "waktu_daftar",
          "tgl_pengambilan",
          "waktu_pengambilan",
          "ket_pengerjaan",
          "no_sampel_lab",
          "petugas_input",
          "no_invoice",
          "kode_ins",
          "jenis_pemeriksaan",
          "catatan_tambahan",
          "total_biaya",
          "status",
          "link_hasil",
          "pemeriksa",
          "status_pembayaran",
          "last_sample_seq",
          "jenis_spesimen",
          "kondisi_sampel",

          "wa_reg_status",
          "wa_reg_sent_at",
          "wa_lhu_status",
          "wa_lhu_sent_at",
          "wa_sent_count",
          "last_wa_sent_at",
        ];

        const updatePayload = {};
        const dateFields = ["tgl_lahir", "tgl_daftar", "tgl_pengambilan"];

        for (const [key, value] of Object.entries(fieldData)) {
          if (ALLOWED_FIELDS.includes(key)) {
            if (dateFields.includes(key) && value) {
              updatePayload[key] = parseDate(value);
            } else if (key === "waktu_daftar" && value) {
              const baseDate = fieldData.tgl_daftar
                ? moment(fieldData.tgl_daftar).format("YYYY-MM-DD")
                : moment().format("YYYY-MM-DD");

              const timeStr = value.length === 5 ? `${value}:00` : value;
              const mTime = moment(`${baseDate}T${timeStr}`);

              updatePayload[key] = mTime.isValid() ? mTime.toDate() : null;
            } else if (key === "umur") {
              updatePayload[key] =
                value !== null && value !== "" ? Number(value) : null;
            } else {
              updatePayload[key] = value;
            }
          }
        }

        // Otomatis teruskan sampel Kesling ke Lab saat kasir menyimpan invoice (status_pembayaran -> sudah_bayar)
        if (updatePayload.status_pembayaran === "sudah_bayar") {
          const currentReg = await tx.registrations.findUnique({
            where: { id: Number(id) },
            include: { kesling_detail: true },
          });
          const isKesling =
            currentReg?.kesling_detail !== null ||
            ["PPC", "NON_PPC", "VEKTOR", "VEKTOR_BPP"].includes(
              currentReg?.asal_sampel,
            );
          if (isKesling && currentReg?.status === "terdaftar") {
            updatePayload.status = "diterima_lab";
          }
        }

        if (Object.keys(updatePayload).length > 0) {
          await tx.registrations.update({
            where: { id: Number(id) },
            data: updatePayload,
          });
        }

        return { id, ...data };
      });
    } catch (err) {
      if (err.code === "P2002")
        throw new Error(`Gagal Update: Nomor Sampel sudah ada di sistem.`);
      throw err;
    }
  },

  // konfirmasi pembayaran kasih
  async confirmPayment(id) {
    const existing = await prisma.registrations.findUnique({
      where: { id: Number(id) },
      include: { kesling_detail: true },
    });

    const isKesling =
      existing?.kesling_detail !== null ||
      ["PPC", "NON_PPC", "VEKTOR", "VEKTOR_BPP"].includes(
        existing?.asal_sampel,
      );

    const nextStatus =
      isKesling && existing.status === "terdaftar"
        ? "diterima_lab"
        : existing.status;

    return await prisma.registrations.update({
      where: { id: Number(id) },
      data: {
        status_pembayaran: "sudah_bayar",
        status: nextStatus,
        updated_at: new Date(),
      },
    });
  },

  // statistik keuangan realtime
  async getFinanceStats(period, startDate, endDate) {
    let dateFilter = "";
    if (period) {
      switch (period) {
        case "today":
          dateFilter = `DATE(created_at) = CURDATE()`;
          break;
        case "this_week":
          dateFilter = `YEARWEEK(created_at, 1) = YEARWEEK(CURDATE(), 1)`;
          break;
        case "this_month":
          dateFilter = `YEAR(created_at) = YEAR(CURDATE()) AND MONTH(created_at) = MONTH(CURDATE())`;
          break;
        case "this_year":
          dateFilter = `YEAR(created_at) = YEAR(CURDATE())`;
          break;
        case "all_time":
          dateFilter = `1=1`;
          break;
        default:
          dateFilter = `created_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`;
      }
    } else if (startDate && endDate) {
      dateFilter = `DATE(created_at) BETWEEN '${startDate}' AND '${endDate}'`;
    } else {
      dateFilter = `created_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`;
    }

    const sqlSummary = `
      SELECT 
        SUM(CASE WHEN status_pembayaran = 'sudah_bayar' THEN total_biaya ELSE 0 END) as total_revenue,
        SUM(CASE WHEN status_pembayaran = 'belum_bayar' THEN total_biaya ELSE 0 END) as pending_revenue,
        COUNT(id) as total_transactions,
        SUM(CASE WHEN status_pembayaran = 'sudah_bayar' THEN 1 ELSE 0 END) as paid_count,
        SUM(CASE WHEN status_pembayaran = 'belum_bayar' THEN 1 ELSE 0 END) as unpaid_count,
        SUM(CASE WHEN status_pembayaran = 'gratis' THEN 1 ELSE 0 END) as free_count
      FROM registrations 
      WHERE ${dateFilter} AND status NOT IN ('batal')
    `;

    const sqlChart = `
      SELECT 
        DATE_FORMAT(created_at, '%Y-%m-%d') as date, 
        SUM(total_biaya) as revenue 
      FROM registrations 
      WHERE ${dateFilter} AND status_pembayaran = 'sudah_bayar' AND status NOT IN ('batal') 
      GROUP BY DATE_FORMAT(created_at, '%Y-%m-%d') 
      ORDER BY date ASC
    `;

    const sqlRecent = `
      SELECT id, no_reg, no_invoice, nama_pasien, asal_sampel, total_biaya, status_pembayaran, created_at 
      FROM registrations 
      WHERE ${dateFilter} 
      ORDER BY created_at DESC
    `;

    const summaryRows = await prisma.$queryRawUnsafe(sqlSummary);
    const chartData = await prisma.$queryRawUnsafe(sqlChart);
    const recentData = await prisma.$queryRawUnsafe(sqlRecent);

    return {
      summary:
        summaryRows.length > 0
          ? {
              total_revenue: Number(summaryRows[0].total_revenue || 0),
              pending_revenue: Number(summaryRows[0].pending_revenue || 0),
              total_transactions: Number(
                summaryRows[0].total_transactions || 0,
              ),
              paid_count: Number(summaryRows[0].paid_count || 0),
              unpaid_count: Number(summaryRows[0].unpaid_count || 0),
              free_count: Number(summaryRows[0].free_count || 0),
            }
          : null,
      chartData: chartData.map((d) => ({ ...d, revenue: Number(d.revenue) })),
      recentData: recentData.map((d) => ({
        ...d,
        total_biaya: Number(d.total_biaya),
      })),
    };
  },

  async delete(id) {
    try {
      await prisma.registrations.delete({ where: { id: Number(id) } });
      return true;
    } catch {
      return false;
    }
  },

  async setStatus(id, status) {
    const updateData = { status: status, updated_at: new Date() };

    if (status === "proses_sampling") {
      updateData.tgl_pengambilan = new Date();
      updateData.waktu_pengambilan = new Date();
    } else if (status === "proses_lab") {
      updateData.waktu_mulai_periksa = new Date();
    } else if (status === "menunggu_verifikasi") {
      updateData.waktu_selesai_periksa = new Date();
    }

    return await prisma.registrations.update({
      where: { id: Number(id) },
      data: updateData,
    });
  },

  async setStatusAndValidator(id, status, validator) {
    const updateData = { status, validator, updated_at: new Date() };
    if (status === "selesai") {
      updateData.validated_at = new Date();
    }

    return await prisma.registrations.update({
      where: { id: Number(id) },
      data: updateData,
    });
  },

  async setLinkResult(id, link) {
    return await prisma.registrations.update({
      where: { id: Number(id) },
      data: { link_hasil: link, status: "selesai", updated_at: new Date() },
    });
  },

  async setVerified(id, verifikatorName) {
    return await prisma.registrations.update({
      where: { id: Number(id) },
      data: {
        status: "selesai_uji",
        verifikator: verifikatorName,
        verified_at: new Date(),
        updated_at: new Date(),
      },
    });
  },

  async search(query) {
    const rows = await prisma.registrations.findMany({
      where: {
        OR: [
          { nama_pasien: { contains: query } },
          { no_reg: { contains: query } },
          { no_sampel_lab: { contains: query } },
          { nik: { contains: query } },
        ],
      },
      orderBy: { created_at: "desc" },
    });
    return rows.map((r) => ({ ...r, total_biaya: Number(r.total_biaya) }));
  },
};

module.exports = RegistrationModel;
