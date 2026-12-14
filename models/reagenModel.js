const prisma = require("../config/prisma");
const moment = require("moment");

const parseDate = (dateStr) => {
  if (!dateStr) return null;
  const m = moment(dateStr);
  return m.isValid() ? m.toDate() : null;
};

const ReagenModel = {
  // Generate kode reagen otomatis jika tidak diisi manual (contoh: RGN-0001)
  async generateKodeReagen(kategori = "REAGEN") {
    const prefixMap = {
      REAGEN: "RGN",
      MEDIA: "MDA",
      BMHP: "BMH",
    };
    const prefix = prefixMap[kategori] || "RGN";
    const count = await prisma.master_reagen.count();
    return `${prefix}-${String(count + 1).padStart(4, "0")}`;
  },

  // Ambil semua katalog reagen beserta batch aktif (urut FEFO: expired terdekat dulu)
  async getAll({ instalasi_id, kategori, include_inactive = false } = {}) {
    const where = {};
    if (!include_inactive) {
      where.is_active = true;
    }
    if (instalasi_id && instalasi_id !== "all") {
      where.instalasi_id = Number(instalasi_id);
    }
    if (kategori && kategori !== "all") {
      where.kategori = kategori;
    }

    const rows = await prisma.master_reagen.findMany({
      where,
      include: {
        master_instalasi: {
          select: {
            id: true,
            kode_instalasi: true,
            nama_instalasi: true,
          },
        },
        batches: {
          where: { stok_batch: { gt: 0 } },
          orderBy: { tgl_kedaluwarsa: "asc" },
        },
      },
      orderBy: [{ nama_reagen: "asc" }],
    });

    const today = moment().startOf("day");

    return rows.map((r) => {
      const stokSaatIni = Number(r.stok_saat_ini || 0);
      const stokMinimum = Number(r.stok_minimum || 0);

      const formattedBatches = r.batches.map((b) => {
        const expDate = moment(b.tgl_kedaluwarsa).startOf("day");
        const daysToExpire = expDate.diff(today, "days");
        return {
          ...b,
          stok_batch: Number(b.stok_batch || 0),
          days_to_expire: daysToExpire,
          is_expired: daysToExpire < 0,
          is_near_expired: daysToExpire >= 0 && daysToExpire <= 60,
        };
      });

      const nearestBatch = formattedBatches[0] || null;

      return {
        ...r,
        stok_saat_ini: stokSaatIni,
        stok_minimum: stokMinimum,
        is_low_stock: stokSaatIni <= stokMinimum,
        has_expired_batch: formattedBatches.some((b) => b.is_expired),
        has_near_expired_batch: formattedBatches.some((b) => b.is_near_expired),
        nearest_expired_date: nearestBatch
          ? nearestBatch.tgl_kedaluwarsa
          : null,
        batches: formattedBatches,
      };
    });
  },

  // Ambil detail 1 reagen lengkap dengan semua batch & 50 log terakhir
  async findById(id) {
    const item = await prisma.master_reagen.findUnique({
      where: { id: Number(id) },
      include: {
        master_instalasi: true,
        batches: {
          orderBy: { tgl_kedaluwarsa: "asc" },
        },
        usage_logs: {
          take: 50,
          orderBy: { created_at: "desc" },
          include: {
            reagen_batch: { select: { no_lot: true, tgl_kedaluwarsa: true } },
            users: { select: { fullname: true, username: true } },
          },
        },
      },
    });

    if (!item) return null;

    return {
      ...item,
      stok_saat_ini: Number(item.stok_saat_ini || 0),
      stok_minimum: Number(item.stok_minimum || 0),
      batches: item.batches.map((b) => ({
        ...b,
        stok_batch: Number(b.stok_batch || 0),
      })),
      usage_logs: item.usage_logs.map((l) => ({
        ...l,
        jumlah: Number(l.jumlah || 0),
      })),
    };
  },

  // Peringatan stok menipis & batch mendekati expired (untuk widget dashboard / banner)
  async getAlerts(daysThreshold = 60) {
    const allItems = await this.getAll();
    const limitDate = moment().add(daysThreshold, "days").endOf("day").toDate();

    const lowStockItems = allItems.filter((item) => item.is_low_stock);

    const expiringBatches = await prisma.reagen_batches.findMany({
      where: {
        stok_batch: { gt: 0 },
        tgl_kedaluwarsa: { lte: limitDate },
        master_reagen: { is_active: true },
      },
      include: {
        master_reagen: {
          include: {
            master_instalasi: { select: { nama_instalasi: true } },
          },
        },
      },
      orderBy: { tgl_kedaluwarsa: "asc" },
    });

    const today = moment().startOf("day");

    return {
      low_stock_count: lowStockItems.length,
      expiring_batch_count: expiringBatches.length,
      low_stock_items: lowStockItems,
      expiring_batches: expiringBatches.map((b) => {
        const daysLeft = moment(b.tgl_kedaluwarsa)
          .startOf("day")
          .diff(today, "days");
        return {
          ...b,
          stok_batch: Number(b.stok_batch || 0),
          days_to_expire: daysLeft,
          is_expired: daysLeft < 0,
        };
      }),
    };
  },

  // Tambah master katalog reagen baru (opsional sekaligus batch stok awal)
  async create(data, petugasId = null) {
    const kategori = data.kategori || "REAGEN";
    const kodeReagen = data.kode_reagen?.trim()
      ? data.kode_reagen.trim().toUpperCase()
      : await this.generateKodeReagen(kategori);

    const initialStock = Number(data.stok_awal || 0);

    return await prisma.$transaction(async (tx) => {
      const created = await tx.master_reagen.create({
        data: {
          kode_reagen: kodeReagen,
          nama_reagen: data.nama_reagen.trim(),
          merk: data.merk?.trim() || null,
          kategori,
          satuan: data.satuan.trim(),
          instalasi_id: data.instalasi_id ? Number(data.instalasi_id) : null,
          stok_saat_ini: initialStock,
          stok_minimum:
            data.stok_minimum !== undefined ? Number(data.stok_minimum) : 5,
          is_active: true,
        },
      });

      // Jika saat pembuatan katalog langsung diisi stok awal + No. Lot + Tgl Expired
      if (initialStock > 0 && data.no_lot && data.tgl_kedaluwarsa) {
        const batch = await tx.reagen_batches.create({
          data: {
            reagen_id: created.id,
            no_lot: data.no_lot.trim().toUpperCase(),
            tgl_kedaluwarsa: parseDate(data.tgl_kedaluwarsa),
            tgl_masuk: parseDate(data.tgl_masuk) || new Date(),
            stok_batch: initialStock,
            keterangan: data.keterangan || "Stok awal katalog",
          },
        });

        await tx.reagen_usage_logs.create({
          data: {
            reagen_id: created.id,
            batch_id: batch.id,
            jenis_transaksi: "MASUK",
            jumlah: initialStock,
            petugas_id: petugasId ? Number(petugasId) : null,
            catatan: `Stok awal (${batch.no_lot})`,
          },
        });
      }

      return created;
    });
  },

  // Update metadata katalog reagen
  async update(id, data) {
    const updateData = {};
    if (data.kode_reagen !== undefined)
      updateData.kode_reagen = data.kode_reagen.trim().toUpperCase();
    if (data.nama_reagen !== undefined)
      updateData.nama_reagen = data.nama_reagen.trim();
    if (data.merk !== undefined) updateData.merk = data.merk?.trim() || null;
    if (data.kategori !== undefined) updateData.kategori = data.kategori;
    if (data.satuan !== undefined) updateData.satuan = data.satuan.trim();
    if (data.instalasi_id !== undefined)
      updateData.instalasi_id = data.instalasi_id
        ? Number(data.instalasi_id)
        : null;
    if (data.stok_minimum !== undefined)
      updateData.stok_minimum = Number(data.stok_minimum);
    if (data.is_active !== undefined)
      updateData.is_active = Boolean(data.is_active);

    return await prisma.master_reagen.update({
      where: { id: Number(id) },
      data: updateData,
    });
  },

  // Tambah stok masuk baru (No. Lot + Tanggal Kedaluwarsa)
  async addStockBatch(reagenId, data, petugasId = null) {
    const jumlahMasuk = Number(data.jumlah || 0);
    if (jumlahMasuk <= 0) {
      throw new Error("Jumlah stok masuk harus lebih dari 0.");
    }
    if (!data.no_lot || !data.tgl_kedaluwarsa) {
      throw new Error("Nomor Lot dan Tanggal Kedaluwarsa wajib diisi.");
    }

    const noLotClean = data.no_lot.trim().toUpperCase();
    const expDate = parseDate(data.tgl_kedaluwarsa);
    const tglMasuk = parseDate(data.tgl_masuk) || new Date();

    return await prisma.$transaction(async (tx) => {
      // Cek apakah No. Lot yang sama dengan tgl kedaluwarsa sama sudah ada
      const existingBatch = await tx.reagen_batches.findFirst({
        where: {
          reagen_id: Number(reagenId),
          no_lot: noLotClean,
          tgl_kedaluwarsa: expDate,
        },
      });

      let batch;
      if (existingBatch) {
        batch = await tx.reagen_batches.update({
          where: { id: existingBatch.id },
          data: {
            stok_batch: { increment: jumlahMasuk },
            keterangan: data.keterangan || existingBatch.keterangan,
          },
        });
      } else {
        batch = await tx.reagen_batches.create({
          data: {
            reagen_id: Number(reagenId),
            no_lot: noLotClean,
            tgl_kedaluwarsa: expDate,
            tgl_masuk: tglMasuk,
            stok_batch: jumlahMasuk,
            keterangan: data.keterangan || null,
          },
        });
      }

      await tx.master_reagen.update({
        where: { id: Number(reagenId) },
        data: {
          stok_saat_ini: { increment: jumlahMasuk },
        },
      });

      await tx.reagen_usage_logs.create({
        data: {
          reagen_id: Number(reagenId),
          batch_id: batch.id,
          jenis_transaksi: "MASUK",
          jumlah: jumlahMasuk,
          petugas_id: petugasId ? Number(petugasId) : null,
          catatan: data.keterangan || `Penerimaan stok Lot ${noLotClean}`,
        },
      });

      return batch;
    });
  },

  // Pengurangan / penyesuaian stok manual (RUSAK_EXPIRED / ADJUSTMENT)
  async adjustStock(reagenId, data, petugasId = null) {
    const jumlah = Number(data.jumlah || 0);
    if (jumlah <= 0) {
      throw new Error("Jumlah penyesuaian harus lebih dari 0.");
    }

    const jenis = data.jenis_transaksi || "RUSAK_EXPIRED"; // RUSAK_EXPIRED | ADJUSTMENT
    const batchId = data.batch_id ? Number(data.batch_id) : null;

    return await prisma.$transaction(async (tx) => {
      const reagen = await tx.master_reagen.findUnique({
        where: { id: Number(reagenId) },
      });
      if (!reagen) throw new Error("Data reagen tidak ditemukan.");

      if (batchId) {
        const batch = await tx.reagen_batches.findUnique({
          where: { id: batchId },
        });
        if (!batch) throw new Error("Batch / No. Lot tidak ditemukan.");
        if (Number(batch.stok_batch) < jumlah) {
          throw new Error(
            `Stok pada Lot ${batch.no_lot} tidak mencukupi (Sisa: ${batch.stok_batch}).`,
          );
        }

        await tx.reagen_batches.update({
          where: { id: batchId },
          data: { stok_batch: { decrement: jumlah } },
        });
      }

      const newTotal = Math.max(0, Number(reagen.stok_saat_ini) - jumlah);
      await tx.master_reagen.update({
        where: { id: Number(reagenId) },
        data: { stok_saat_ini: newTotal },
      });

      return await tx.reagen_usage_logs.create({
        data: {
          reagen_id: Number(reagenId),
          batch_id: batchId,
          jenis_transaksi: jenis,
          jumlah,
          petugas_id: petugasId ? Number(petugasId) : null,
          catatan: data.catatan || `Pengurangan stok (${jenis})`,
        },
      });
    });
  },

  // Pengambilan barang dari gudang oleh pegawai / instalasi / bagian
  async withdrawStock(reagenId, data, petugasGudangId = null) {
    const jumlahAmbil = Number(data.jumlah || 0);
    if (jumlahAmbil <= 0) {
      throw new Error("Jumlah pengambilan barang harus lebih dari 0.");
    }
    if (!data.nama_pengambil || !data.nama_pengambil.trim()) {
      throw new Error("Nama pegawai yang mengambil barang wajib diisi.");
    }
    if (!data.bagian_instalasi || !data.bagian_instalasi.trim()) {
      throw new Error("Bagian / Instalasi asal pengambil wajib diisi.");
    }

    const batchId = data.batch_id ? Number(data.batch_id) : null;

    return await prisma.$transaction(async (tx) => {
      const reagen = await tx.master_reagen.findUnique({
        where: { id: Number(reagenId) },
      });
      if (!reagen) throw new Error("Data barang/reagen tidak ditemukan.");

      if (Number(reagen.stok_saat_ini) < jumlahAmbil) {
        throw new Error(
          `Stok gudang tidak mencukupi (Tersedia: ${reagen.stok_saat_ini} ${reagen.satuan}).`,
        );
      }

      let usedBatchId = batchId;

      if (batchId) {
        const batch = await tx.reagen_batches.findUnique({
          where: { id: batchId },
        });
        if (!batch) throw new Error("Batch / No. Lot tidak ditemukan.");
        if (Number(batch.stok_batch) < jumlahAmbil) {
          throw new Error(
            `Stok pada Lot ${batch.no_lot} tidak mencukupi (Sisa: ${batch.stok_batch} ${reagen.satuan}).`,
          );
        }

        await tx.reagen_batches.update({
          where: { id: batchId },
          data: { stok_batch: { decrement: jumlahAmbil } },
        });
      } else {
        // Jika batch tidak dipilih manual, otomatis potong berurutan dari batch expired terdekat (FEFO)
        const activeBatches = await tx.reagen_batches.findMany({
          where: { reagen_id: Number(reagenId), stok_batch: { gt: 0 } },
          orderBy: { tgl_kedaluwarsa: "asc" },
        });

        let sisaPotong = jumlahAmbil;
        for (const b of activeBatches) {
          if (sisaPotong <= 0) break;
          if (!usedBatchId) usedBatchId = b.id;

          const potong = Math.min(Number(b.stok_batch), sisaPotong);
          await tx.reagen_batches.update({
            where: { id: b.id },
            data: { stok_batch: { decrement: potong } },
          });
          sisaPotong -= potong;
        }
      }

      await tx.master_reagen.update({
        where: { id: Number(reagenId) },
        data: {
          stok_saat_ini: { decrement: jumlahAmbil },
        },
      });

      return await tx.reagen_usage_logs.create({
        data: {
          reagen_id: Number(reagenId),
          batch_id: usedBatchId,
          jenis_transaksi: "AMBIL_BARANG",
          jumlah: jumlahAmbil,
          nama_pengambil: data.nama_pengambil.trim(),
          bagian_instalasi: data.bagian_instalasi.trim(),
          petugas_id: petugasGudangId ? Number(petugasGudangId) : null,
          catatan: data.catatan?.trim() || null,
        },
      });
    });
  },

  // Ambil riwayat transaksi reagen
  async getLogs({ reagen_id, jenis_transaksi, limit = 100 } = {}) {
    const where = {};
    if (reagen_id) where.reagen_id = Number(reagen_id);
    if (jenis_transaksi && jenis_transaksi !== "all") {
      where.jenis_transaksi = jenis_transaksi;
    }

    const logs = await prisma.reagen_usage_logs.findMany({
      where,
      take: Number(limit),
      orderBy: { created_at: "desc" },
      include: {
        master_reagen: {
          select: {
            kode_reagen: true,
            nama_reagen: true,
            merk: true,
            satuan: true,
          },
        },
        reagen_batch: {
          select: { no_lot: true, tgl_kedaluwarsa: true },
        },
        users: {
          select: { fullname: true, username: true },
        },
      },
    });

    return logs.map((l) => ({
      ...l,
      jumlah: Number(l.jumlah || 0),
    }));
  },

  // Rekapitulasi mutasi gudang (Masuk, Ambil Barang per Bagian/Instalasi, Rusak/Expired)
  async getRecap({ startDate, endDate, bagian_instalasi, kategori } = {}) {
    const dateFilter = {};
    if (startDate) {
      dateFilter.gte = moment(startDate).startOf("day").toDate();
    }
    if (endDate) {
      dateFilter.lte = moment(endDate).endOf("day").toDate();
    }

    const logWhere = {};
    if (Object.keys(dateFilter).length > 0) {
      logWhere.created_at = dateFilter;
    }
    if (bagian_instalasi && bagian_instalasi !== "all") {
      logWhere.bagian_instalasi = { contains: bagian_instalasi };
    }
    if (kategori && kategori !== "all") {
      logWhere.master_reagen = { kategori };
    }

    // 1. Ambil seluruh log pada periode & filter tersebut
    const logs = await prisma.reagen_usage_logs.findMany({
      where: logWhere,
      orderBy: { created_at: "desc" },
      include: {
        master_reagen: {
          select: {
            id: true,
            kode_reagen: true,
            nama_reagen: true,
            merk: true,
            kategori: true,
            satuan: true,
            stok_saat_ini: true,
          },
        },
        reagen_batch: {
          select: { no_lot: true, tgl_kedaluwarsa: true },
        },
        users: {
          select: { fullname: true, username: true },
        },
      },
    });

    // 2. Hitung ringkasan & kelompokkan per item serta per bagian/instalasi
    let totalMasuk = 0;
    let totalAmbil = 0;
    let totalRusakExpired = 0;
    let countTransaksiAmbil = 0;

    const itemMap = new Map();
    const bagianMap = new Map();

    for (const l of logs) {
      const qty = Number(l.jumlah || 0);
      const r = l.master_reagen;

      if (l.jenis_transaksi === "MASUK") totalMasuk += qty;
      if (l.jenis_transaksi === "AMBIL_BARANG") {
        totalAmbil += qty;
        countTransaksiAmbil += 1;
      }
      if (l.jenis_transaksi === "RUSAK_EXPIRED") totalRusakExpired += qty;

      // Agregasi per item barang
      if (r) {
        if (!itemMap.has(r.id)) {
          itemMap.set(r.id, {
            reagen_id: r.id,
            kode_reagen: r.kode_reagen,
            nama_reagen: r.nama_reagen,
            merk: r.merk || "-",
            kategori: r.kategori,
            satuan: r.satuan,
            total_masuk: 0,
            total_ambil: 0,
            total_rusak_expired: 0,
            stok_akhir: Number(r.stok_saat_ini || 0),
          });
        }
        const itemEntry = itemMap.get(r.id);
        if (l.jenis_transaksi === "MASUK") itemEntry.total_masuk += qty;
        if (l.jenis_transaksi === "AMBIL_BARANG") itemEntry.total_ambil += qty;
        if (l.jenis_transaksi === "RUSAK_EXPIRED")
          itemEntry.total_rusak_expired += qty;
      }

      // Agregasi per Bagian / Instalasi (khusus AMBIL_BARANG)
      if (l.jenis_transaksi === "AMBIL_BARANG") {
        const bagianKey = l.bagian_instalasi || "Tidak Disebutkan";
        if (!bagianMap.has(bagianKey)) {
          bagianMap.set(bagianKey, {
            bagian_instalasi: bagianKey,
            jumlah_transaksi: 0,
            total_item_diambil: 0,
          });
        }
        const bagEntry = bagianMap.get(bagianKey);
        bagEntry.jumlah_transaksi += 1;
        bagEntry.total_item_diambil += qty;
      }
    }

    return {
      summary: {
        total_masuk: totalMasuk,
        total_ambil: totalAmbil,
        total_rusak_expired: totalRusakExpired,
        count_transaksi_ambil: countTransaksiAmbil,
        total_logs: logs.length,
      },
      by_item: Array.from(itemMap.values()).sort((a, b) =>
        a.nama_reagen.localeCompare(b.nama_reagen),
      ),
      by_bagian: Array.from(bagianMap.values()).sort(
        (a, b) => b.jumlah_transaksi - a.jumlah_transaksi,
      ),
      logs: logs.map((l) => ({
        ...l,
        jumlah: Number(l.jumlah || 0),
      })),
    };
  },

  async delete(id) {
    // Soft delete agar riwayat log uji lab tetap utuh
    return await prisma.master_reagen.update({
      where: { id: Number(id) },
      data: { is_active: false },
    });
  },
};

module.exports = ReagenModel;
