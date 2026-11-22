const RegistrationModel = require("../models/registrationModel");
const TestModel = require("../models/testModel");
const prisma = require("../config/prisma");
const path = require("node:path");
const fs = require("node:fs");

// sendLhuPdfNotification dan generator Patklin
const {
  sendRegistrationNotification,
  sendLhuPdfNotification,
} = require("../services/wahaService");
const {
  generatePatklinPdf,
} = require("../services/pdfGenerators/patklinPdfGenerator");

require("dotenv").config();

const PUBLIC_RESULTS_DIR = path.join(__dirname, "..", "public", "results");
if (!fs.existsSync(PUBLIC_RESULTS_DIR)) {
  fs.mkdirSync(PUBLIC_RESULTS_DIR, { recursive: true });
}

// 1. GET ALL
exports.getAllRegistrations = async (req, res) => {
  try {
    const { search } = req.query;
    const user = req.user;
    const userRoles = user.roles || [];

    if (userRoles.includes("lab") && !userRoles.includes("admin")) {
      return res.json({
        success: true,
        data: [],
        count: 0,
        message: "Akses daftar global dibatasi untuk Lab (Gunakan antrian lab)",
      });
    }

    let rows;
    if (search) {
      rows = await RegistrationModel.search(search);
    } else {
      rows = await RegistrationModel.getAll();
    }

    res.json({
      success: true,
      data: rows,
      count: rows.length,
    });
  } catch (err) {
    console.error("Error getting registrations:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 2. FILTER BY PARAMETER
exports.getRegistrationsByParameter = async (req, res) => {
  try {
    const { parameterName } = req.query;
    if (!parameterName) {
      return res.status(400).json({
        success: false,
        message: "Nama parameter wajib disertakan pada query.",
      });
    }
    const results = await TestModel.getRegistrationsByParameter(parameterName);
    res.json({ success: true, count: results.length, data: results });
  } catch (err) {
    console.error("Error filtering by parameter:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 3. GET BY ID
exports.getRegistrationById = async (req, res) => {
  try {
    const { id } = req.params;
    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Registration not found" });
    }
    res.json({ success: true, data: registration });
  } catch (err) {
    console.error("Error getting registration:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 4. CHECK NIK
exports.checkPatientByNik = async (req, res) => {
  try {
    const { nik } = req.params;
    if (!nik || nik.length < 16) {
      return res
        .status(400)
        .json({ success: false, message: "NIK tidak valid" });
    }
    const patient = await RegistrationModel.findLastPatientByNik(nik);
    if (patient) {
      return res.json({
        success: true,
        found: true,
        data: patient,
        message: "Data pasien lama ditemukan",
      });
    } else {
      return res.json({
        success: true,
        found: false,
        message: "Data tidak ditemukan (Pasien Baru)",
      });
    }
  } catch (err) {
    console.error("Error checking NIK:", err);
    res
      .status(500)
      .json({ success: false, message: "Server error saat pengecekan NIK" });
  }
};

// 5. CHECK SAMPLE NO
exports.checkSampleNo = async (req, res) => {
  try {
    const { no_sampel } = req.params;
    const { excludeId } = req.query;
    if (!no_sampel) {
      return res
        .status(400)
        .json({ success: false, message: "Nomor sampel kosong" });
    }
    const cleanNo = no_sampel.trim().toUpperCase();
    const available = await RegistrationModel.checkSampleAvailability(
      cleanNo,
      excludeId,
    );
    res.json({
      success: true,
      available: available,
      message: available ? "Tersedia" : "Sudah digunakan",
    });
  } catch (err) {
    console.error("Check sample error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 6. FINANCE DASHBOARD
exports.getFinanceDashboard = async (req, res) => {
  try {
    const { period, startDate, endDate } = req.query;
    const data = await RegistrationModel.getFinanceStats(
      period,
      startDate,
      endDate,
    );
    res.json({ success: true, data: data });
  } catch (err) {
    console.error("Error getting finance stats:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 7. CREATE REGISTRATION
exports.createRegistration = async (req, res) => {
  try {
    const data = req.body;
    const user = req.user;

    if (!data.petugas_input) {
      data.petugas_input = user.fullname;
    }

    if (data.tgl_daftar) {
      const jamDaftar = data.waktu_daftar
        ? `${data.waktu_daftar}:00`
        : "12:00:00";
      data.tgl_daftar = new Date(`${data.tgl_daftar}T${jamDaftar}+07:00`);
    }

    if (data.tgl_lahir) {
      data.tgl_lahir = new Date(`${data.tgl_lahir}T12:00:00+07:00`);
    }

    if (data.tgl_pengambilan) {
      data.tgl_pengambilan = new Date(`${data.tgl_pengambilan}T12:00:00+07:00`);
    }

    const result = await RegistrationModel.create(data);
    const fullRegistrationData = await RegistrationModel.findById(result.id);

    let waStatus = "pending";
    let waSentAt = null;

    // Cek apakah notifikasi WA dinonaktifkan di system_settings
    const waSetting = await prisma.system_settings.findUnique({
      where: { setting_key: "waha_session" },
    });
    const isWaDisabled =
      (req.body.session || waSetting?.setting_value) === "disabled";

    if (
      !isWaDisabled &&
      fullRegistrationData &&
      fullRegistrationData.no_kontak
    ) {
      try {
        // Mendukung dynamic session opsional dari body request
        const customSession = req.body.session || null;
        const wahaRes = await sendRegistrationNotification(
          fullRegistrationData,
          customSession,
        );
        if (wahaRes) {
          waStatus = "success";
          waSentAt = new Date();
        } else {
          waStatus = "failed";
          waSentAt = new Date();
        }
      } catch (waErr) {
        console.error("Gagal mengirim WA Registrasi:", waErr);
        waStatus = "failed";
        waSentAt = new Date();
      }

      await prisma.registrations.update({
        where: { id: Number(result.id) },
        data: {
          wa_reg_status: waStatus,
          wa_reg_sent_at: waSentAt,
        },
      });
    }

    res.status(201).json({
      success: true,
      message: "Data berhasil disimpan",
      data: {
        ...fullRegistrationData,
        wa_reg_status: waStatus,
        wa_reg_sent_at: waSentAt,
      },
    });
  } catch (err) {
    console.error("Error creating registration:", err);
    res
      .status(500)
      .json({ success: false, message: "Server error: " + err.message });
  }
};

// 7B. CREATE REGISTRATION KESLING (PPC / NON-PPC - MENDUKUNG BULK / MULTI SAMPEL)
exports.createKeslingRegistration = async (req, res) => {
  try {
    const data = req.body;
    const user = req.user;

    if (!data.petugas_input) {
      data.petugas_input = user.fullname || user.username;
    }

    const createdList = await RegistrationModel.createKeslingBulk(data);

    let waStatus = "pending";
    let waSentAt = null;

    // Cek apakah notifikasi WA dinonaktifkan di system_settings (sinkron dengan update terbarumu)
    const waSetting = await prisma.system_settings.findUnique({
      where: { setting_key: "waha_session" },
    });
    const customSession = req.body.session || null;
    const isWaDisabled =
      (customSession || waSetting?.setting_value) === "disabled";

    // Kirim HANYA 1 pesan WA rangkuman jika WA aktif dan no_kontak diisi
    if (!isWaDisabled && createdList.length > 0 && data.no_kontak) {
      try {
        const firstReg = await RegistrationModel.findById(createdList[0].id);
        const totalSemuaBiaya = createdList.reduce(
          (sum, item) => sum + item.total_biaya,
          0,
        );
        const listNoSampel = createdList.map((c) => c.no_sampel_lab).join(", ");

        const consolidatedDataForWa = {
          ...firstReg,
          nama_pasien: data.nama_pasien,
          no_reg:
            createdList.length > 1
              ? `${createdList[0].no_reg} s/d ${createdList[createdList.length - 1].no_reg} (${createdList.length} Sampel)`
              : createdList[0].no_reg,
          no_sampel_lab: listNoSampel,
          total_biaya: totalSemuaBiaya,
        };

        const wahaRes = await sendRegistrationNotification(
          consolidatedDataForWa,
          customSession,
        );

        waStatus = wahaRes ? "success" : "failed";
        waSentAt = new Date();
      } catch (waErr) {
        console.error("Gagal mengirim WA Registrasi Kesling:", waErr);
        waStatus = "failed";
        waSentAt = new Date();
      }

      const createdIds = createdList.map((c) => c.id);
      await prisma.registrations.updateMany({
        where: { id: { in: createdIds } },
        data: {
          wa_reg_status: waStatus,
          wa_reg_sent_at: waSentAt,
        },
      });
    }

    res.status(201).json({
      success: true,
      message: `Berhasil mendaftarkan ${createdList.length} sampel Kesehatan Lingkungan!`,
      data: createdList,
      wa_reg_status: waStatus,
    });
  } catch (err) {
    console.error("Error creating kesling registration:", err);
    res
      .status(500)
      .json({ success: false, message: err.message || "Server error" });
  }
};

// 8. LAST INVOICE
exports.getLastInvoice = async (req, res) => {
  try {
    const lastInvoice = await RegistrationModel.getLastInvoice();
    res.json({ success: true, data: lastInvoice });
  } catch (err) {
    console.error("Error getting last invoice:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 9. START SAMPLING
exports.startSampling = async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user;
    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Data tidak ditemukan" });
    }

    if (
      registration.status_pembayaran !== "sudah_bayar" &&
      registration.status_pembayaran !== "gratis"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Pasien belum melunasi pembayaran! Konfirmasi pembayaran di kasir terlebih dahulu sebelum proses sampling.",
      });
    }

    await prisma.registrations.update({
      where: { id: Number(id) },
      data: {
        status: "proses_sampling",
        petugas_sampling: user.fullname || user.username,
        waktu_sampling: new Date(),
      },
    });

    res.json({
      success: true,
      message: "Status: Sedang dalam pengambilan sampel",
    });
  } catch (err) {
    console.error("Error starting sampling:", err);
    res.status(500).json({ success: false, message: "Gagal update status" });
  }
};

// 10. TERUSKAN KE LAB
exports.sendToLab = async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user;

    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Data tidak ditemukan" });
    }

    if (
      registration.status_pembayaran !== "sudah_bayar" &&
      registration.status_pembayaran !== "gratis"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Pasien belum melunasi pembayaran! Pembayaran wajib dikonfirmasi di kasir sebelum diteruskan ke Lab.",
      });
    }

    await prisma.registrations.update({
      where: { id: Number(id) },
      data: {
        status: "diterima_lab",
        petugas_sampling:
          registration.petugas_sampling || user.fullname || user.username,
        waktu_sampling: registration.waktu_sampling || new Date(),
        waktu_pengambilan: new Date(),
        updated_at: new Date(),
      },
    });

    res.json({
      success: true,
      message: "Sampel berhasil diteruskan ke Laboratorium",
    });
  } catch (err) {
    console.error("Error sending to lab:", err);
    res.status(500).json({ success: false, message: "Gagal update status" });
  }
};

// 11. RECEIVE SAMPLE
exports.receiveSample = async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user;
    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Registration not found" });
    }
    await prisma.registrations.update({
      where: { id: Number(id) },
      data: {
        status: "diterima_lab",
        petugas_sampling:
          registration.petugas_sampling || user.fullname || user.username,
        waktu_sampling: registration.waktu_sampling || new Date(),
        waktu_pengambilan: new Date(),
        updated_at: new Date(),
      },
    });

    res.json({ success: true, message: "Sampel diterima di lab" });
  } catch (err) {
    console.error("Error receiving sample:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 12. UPDATE REGISTRATION
exports.updateRegistration = async (req, res) => {
  try {
    const { id } = req.params;
    let data = req.body;
    const user = req.user;
    const userRoles = user.roles || [];

    const existingData = await RegistrationModel.findById(id);
    if (!existingData) {
      return res
        .status(404)
        .json({ success: false, message: "Data registrasi tidak ditemukan" });
    }

    if (existingData.status !== "terdaftar") {
      if (userRoles.includes("input") && !userRoles.includes("admin")) {
        return res.status(403).json({
          success: false,
          message:
            "Akses ditolak. Data sudah diproses/masuk antrian, tidak dapat diedit oleh petugas pendaftaran.",
        });
      }

      if (data.items || data.pemeriksaan_ids) {
        delete data.items;
        delete data.pemeriksaan_ids;
        delete data.total_biaya;
      }
    }

    if (data.tgl_daftar) {
      const jamDaftar = data.waktu_daftar
        ? `${data.waktu_daftar}:00`
        : "12:00:00";
      data.tgl_daftar = new Date(`${data.tgl_daftar}T${jamDaftar}+07:00`);
    }

    if (data.tgl_lahir) {
      data.tgl_lahir = new Date(`${data.tgl_lahir}T12:00:00+07:00`);
    }

    const registration = await RegistrationModel.update(id, data);
    res.json({
      success: true,
      message:
        existingData.status !== "terdaftar"
          ? "Identitas & Invoice berhasil diupdate. (Item pemeriksaan dikunci karena status sudah berjalan)"
          : "Registration updated successfully",
      data: registration,
    });
  } catch (err) {
    console.error("Error updating registration:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 13. DELETE REGISTRATION
exports.deleteRegistration = async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user;
    const userRoles = user.roles || (user.role ? [user.role] : []);

    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Data registrasi tidak ditemukan" });
    }

    const isPaid =
      registration.status_pembayaran === "sudah_bayar" ||
      registration.status_pembayaran === "gratis" ||
      registration.status_pembayaran === "lunas";

    if (isPaid && !userRoles.includes("admin")) {
      return res.status(403).json({
        success: false,
        message:
          "Akses ditolak. Transaksi yang sudah dikonfirmasi pembayaran/lunas hanya dapat dihapus oleh Admin.",
      });
    }

    if (
      userRoles.includes("input") &&
      !userRoles.includes("admin") &&
      registration.status !== "terdaftar"
    ) {
      return res.status(403).json({
        success: false,
        message:
          "Akses ditolak. Petugas input hanya boleh menghapus data yang belum diproses (Status: Terdaftar).",
      });
    }

    await RegistrationModel.delete(id);
    res.json({ success: true, message: "Registration deleted successfully" });
  } catch (err) {
    console.error("Error deleting registration:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 14. HELPER UTILS
exports.getNextSampleSeq = async (req, res) => {
  try {
    const result = await RegistrationModel.getNextSampleSeq();
    res.json({
      success: true,
      next_seq: result.next_seq,
      last_sample_string: result.last_sample_string,
    });
  } catch (err) {
    console.error("Gagal mendapatkan nomor urut:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 15. CONFIRM PAYMENT (KASIR)
exports.confirmPayment = async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await RegistrationModel.findById(id);

    if (!existing) {
      return res
        .status(404)
        .json({ success: false, message: "Data registrasi tidak ditemukan" });
    }

    if (existing.status_pembayaran === "sudah_bayar") {
      return res
        .status(400)
        .json({ success: false, message: "Transaksi ini sudah lunas" });
    }

    const updated = await RegistrationModel.confirmPayment(id);
    res.json({
      success: true,
      message: "Pembayaran berhasil dikonfirmasi (Lunas)",
      data: updated,
    });
  } catch (err) {
    console.error("Error confirming payment:", err);
    res
      .status(500)
      .json({ success: false, message: "Gagal mengonfirmasi pembayaran" });
  }
};

// 16. GET LAB QUEUE
exports.getLabQueue = async (req, res) => {
  try {
    const user = req.user;
    const primaryRole =
      user.roles && user.roles.length > 0 ? user.roles[0] : "lab";
    const rows = await RegistrationModel.getLabQueue(
      primaryRole,
      user.instalasi_id,
    );
    res.json({ success: true, data: rows });
  } catch (err) {
    console.error("Error getting lab queue:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 17. PUBLISH RESULTS
exports.publishResults = async (req, res) => {
  try {
    const { id } = req.params;
    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Registration not found" });
    }
    const tests = await TestModel.getTestsByRegistrationId(id);
    if (tests.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "No test results available" });
    }
    const allTestsCompleted = tests.every((t) => t.status === "completed");
    if (!allTestsCompleted) {
      return res.status(400).json({
        success: false,
        message: "Some test results are not completed yet",
      });
    }
    const validationStats = await TestModel.areAllTestsValidated(id);
    if (validationStats.rejected > 0) {
      return res.status(400).json({
        success: false,
        message: "Some test results are rejected. Please fix them first.",
      });
    }
    if (validationStats.approved < validationStats.total) {
      return res
        .status(400)
        .json({ success: false, message: "Not all tests have been validated" });
    }

    const filename = `result_${registration.no_sampel_lab}_${Date.now()}.pdf`;
    const baseUrl = process.env.BASE_URL || "https://lims.labkesmas-aceh.go.id";
    const link = `${baseUrl}/public/results/${filename}`;
    await RegistrationModel.setLinkResult(id, link);

    res.json({
      success: true,
      message: "PDF hasil berhasil digenerate",
      data: { link: link, filename: filename },
    });
  } catch (err) {
    console.error("Error publishing results:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 18. START PROCESSING
exports.startProcessing = async (req, res) => {
  try {
    const { id } = req.params;
    await RegistrationModel.setStatus(id, "proses_lab");
    res.json({ success: true, message: "Sampel mulai diproses oleh lab" });
  } catch (err) {
    console.error("Error starting processing:", err);
    res.status(500).json({ success: false, message: "Gagal memproses sampel" });
  }
};

// 19. GET REGISTRATION STATS
exports.getRegistrationStats = async (req, res) => {
  try {
    const sql = `
          SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN status = 'terdaftar' THEN 1 ELSE 0 END) as waiting_queue,
            SUM(CASE WHEN status = 'proses_sampling' THEN 1 ELSE 0 END) as in_sampling,
            SUM(CASE WHEN status = 'diterima_lab' THEN 1 ELSE 0 END) as diterima_lab,
            SUM(CASE WHEN status = 'proses_lab' THEN 1 ELSE 0 END) as in_testing,
            SUM(CASE WHEN status = 'menunggu_verifikasi' THEN 1 ELSE 0 END) as waiting_verification,
            SUM(CASE WHEN status = 'selesai_uji' THEN 1 ELSE 0 END) as waiting_validation,
            SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) as completed
          FROM registrations
        `;

    const result = await prisma.$queryRawUnsafe(sql);
    const data = result[0];

    res.json({
      success: true,
      data:
        result.length > 0
          ? {
              total: Number(data.total || 0),
              waiting_queue: Number(data.waiting_queue || 0),
              in_sampling: Number(data.in_sampling || 0),
              diterima_lab: Number(data.diterima_lab || 0),
              in_testing: Number(data.in_testing || 0),
              waiting_verification: Number(data.waiting_verification || 0),
              waiting_validation: Number(data.waiting_validation || 0),
              completed: Number(data.completed || 0),
            }
          : {},
    });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 20. VERIFY REGISTRATION
exports.verifyRegistration = async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user;
    const userRoles = user.roles || (user.role ? [user.role] : []);

    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Data tidak ditemukan" });
    }

    const hasVerifyPermission = userRoles.some((r) =>
      ["lab", "lab_verifikator", "admin"].includes(r),
    );
    if (!hasVerifyPermission) {
      return res.status(403).json({
        success: false,
        message: "Akses ditolak untuk melakukan verifikasi",
      });
    }

    const namaVerifikator = user.fullname || user.username;

    await prisma.registrations.update({
      where: { id: Number(id) },
      data: {
        status: "selesai_uji",
        verifikator: namaVerifikator,
        verified_at: new Date(),
        updated_at: new Date(),
      },
    });

    res.json({
      success: true,
      message:
        "Data berhasil diverifikasi dan diteruskan ke Dokter / Validator",
      data: { verifikator: namaVerifikator },
    });
  } catch (err) {
    console.error("Error verifying registration:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 21. FINALIZE REGISTRATION
exports.finalizeRegistration = async (req, res) => {
  try {
    const { id } = req.params;
    const user = req.user;
    const userRoles = user.roles || [];

    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Data tidak ditemukan" });
    }

    if (registration.status !== "selesai_uji" && !userRoles.includes("admin")) {
      return res.status(400).json({
        success: false,
        message: "Data belum diverifikasi oleh Analis / Verifikator.",
      });
    }

    const hasFinalizePermission = userRoles.some((r) =>
      ["validator", "admin"].includes(r),
    );
    if (!hasFinalizePermission) {
      return res.status(403).json({
        success: false,
        message: "Hanya validator atau admin yang dapat melakukan ACC final",
      });
    }

    const validatorName = user.fullname;
    await RegistrationModel.setStatusAndValidator(id, "selesai", validatorName);

    const updatedRegistration = await RegistrationModel.findById(id);
    const tests = await TestModel.getTestsByRegistrationId(id);

    if (updatedRegistration && updatedRegistration.no_kontak) {
      const pdfPublicUrl = await generatePatklinPdf(
        { ...updatedRegistration, validator: validatorName },
        tests,
      );
      await RegistrationModel.setLinkResult(id, pdfPublicUrl);
    }

    res.json({
      success: true,
      message:
        "Registrasi telah divalidasi dan dokumen LHU resmi berhasil diterbitkan.",
    });
  } catch (err) {
    console.error("Error finalizing registration:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 22. GET ALL TIME STATS
exports.getAllTimeStats = async (req, res) => {
  try {
    const sql = `
            SELECT 
                COUNT(*) as total,
                SUM(CASE WHEN status = 'terdaftar' THEN 1 ELSE 0 END) as terdaftar,
                SUM(CASE WHEN status = 'diterima_lab' THEN 1 ELSE 0 END) as diterima_lab,
                SUM(CASE WHEN status = 'proses_lab' THEN 1 ELSE 0 END) as proses_lab,
                SUM(CASE WHEN status = 'selesai_uji' THEN 1 ELSE 0 END) as selesai_uji,
                SUM(CASE WHEN status = 'selesai' THEN 1 ELSE 0 END) as selesai
            FROM registrations
        `;

    const result = await prisma.$queryRawUnsafe(sql);
    const data = result[0];

    res.json({
      success: true,
      data:
        result.length > 0
          ? {
              total: Number(data.total || 0),
              terdaftar: Number(data.terdaftar || 0),
              diterima_lab: Number(data.diterima_lab || 0),
              proses_lab: Number(data.proses_lab || 0),
              selesai_uji: Number(data.selesai_uji || 0),
              selesai: Number(data.selesai || 0),
            }
          : {
              total: 0,
              terdaftar: 0,
              diterima_lab: 0,
              proses_lab: 0,
              selesai_uji: 0,
              selesai: 0,
            },
    });
  } catch (err) {
    console.error("Error getting all time stats:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 23. GET NEXT RM
exports.getNextRm = async (req, res) => {
  try {
    const data = await RegistrationModel.getNextRekamMedik();
    res.json({ success: true, data });
  } catch (err) {
    console.error("Gagal mendapatkan RM:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

// 24. CHECK PATIENT BY RM
exports.checkPatientByRm = async (req, res) => {
  try {
    const { rm } = req.params;
    if (!rm) {
      return res
        .status(400)
        .json({ success: false, message: "RM tidak valid" });
    }
    const patient = await RegistrationModel.findLastPatientByRm(rm);
    if (patient) {
      return res.json({
        success: true,
        found: true,
        data: patient,
        message: "Data pasien lama ditemukan berdasarkan RM",
      });
    } else {
      return res.json({
        success: true,
        found: false,
        message: "RM belum terdaftar (Pasien Baru)",
      });
    }
  } catch (err) {
    console.error("Error checking RM:", err);
    res
      .status(500)
      .json({ success: false, message: "Server error saat pengecekan RM" });
  }
};

// 25. UPDATE SPESIMEN
exports.updateSpesimen = async (req, res) => {
  try {
    const { id } = req.params;
    const { jenis_spesimen, kondisi_sampel } = req.body;
    await RegistrationModel.update(id, { jenis_spesimen, kondisi_sampel });
    res.json({ success: true, message: "Jenis spesimen berhasil disimpan" });
  } catch (err) {
    console.error("Error updating spesimen:", err);
    res.status(500).json({
      success: false,
      message: "Server error gagal menyimpan spesimen",
    });
  }
};

// 26. UPLOAD CUSTOM LHU
exports.uploadCustomLHU = async (req, res) => {
  try {
    const { id } = req.params;
    if (!req.file) {
      return res
        .status(400)
        .json({ success: false, message: "File dokumen LHU tidak ditemukan" });
    }
    const existingData = await RegistrationModel.findById(id);
    if (
      existingData &&
      existingData.link_hasil &&
      existingData.link_hasil.includes("custom_lhu_")
    ) {
      const oldFilename = existingData.link_hasil.split("/").pop();
      const oldFilePath = path.join(PUBLIC_RESULTS_DIR, oldFilename);
      if (fs.existsSync(oldFilePath)) {
        fs.unlinkSync(oldFilePath);
      }
    }

    const baseUrl = process.env.BASE_URL || "https://lims.labkesmas-aceh.go.id";
    const link = `${baseUrl}/public/results/${req.file.filename}`;
    await RegistrationModel.setLinkResult(id, link);

    res.json({
      success: true,
      message: "Dokumen LHU Custom berhasil diunggah.",
      data: { link_hasil: link },
    });
  } catch (err) {
    console.error("Upload Custom LHU Error:", err);
    res.status(500).json({
      success: false,
      message: "Terjadi kesalahan pada server saat unggah dokumen",
    });
  }
};

// 27. DELETE CUSTOM LHU
exports.deleteCustomLHU = async (req, res) => {
  try {
    const { id } = req.params;
    const existingData = await RegistrationModel.findById(id);
    if (!existingData || !existingData.link_hasil) {
      return res
        .status(404)
        .json({ success: false, message: "Dokumen LHU tidak ditemukan" });
    }
    if (existingData.link_hasil.includes("custom_lhu_")) {
      const filename = existingData.link_hasil.split("/").pop();
      const filePath = path.join(PUBLIC_RESULTS_DIR, filename);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    await RegistrationModel.setLinkResult(id, null);
    res.json({
      success: true,
      message:
        "Custom LHU berhasil dihapus. Sistem kembali menggunakan LHU otomatis.",
    });
  } catch (err) {
    console.error("Delete Custom LHU Error:", err);
    res.status(500).json({
      success: false,
      message: "Terjadi kesalahan pada server saat menghapus dokumen",
    });
  }
};

// 28. SEND WAHA PDF MANUAL
exports.sendWahaPdfManual = async (req, res) => {
  try {
    const { id } = req.params;
    const customSession = req.body.session || null; // Dukungan dynamic session opsional
    const waSetting = await prisma.system_settings.findUnique({
      where: { setting_key: "waha_session" },
    });
    if ((customSession || waSetting?.setting_value) === "disabled") {
      return res.status(400).json({
        success: false,
        message:
          "Notifikasi WhatsApp sedang dinonaktifkan di Pengaturan Sistem.",
      });
    }
    const registration = await RegistrationModel.findById(id);
    if (!registration) {
      return res
        .status(404)
        .json({ success: false, message: "Data registrasi tidak ditemukan" });
    }

    if (!registration.no_kontak) {
      await prisma.registrations.update({
        where: { id: parseInt(id) },
        data: {
          wa_lhu_status: "failed",
          wa_lhu_sent_at: new Date(),
        },
      });
      return res.status(400).json({
        success: false,
        message: "Nomor WhatsApp/kontak pasien tidak tersedia",
      });
    }

    let filename = "";
    let pdfPublicUrl = "";
    if (
      registration.link_hasil &&
      registration.link_hasil.includes("custom_lhu_")
    ) {
      filename = registration.link_hasil.split("/").pop();
      pdfPublicUrl = registration.link_hasil;
    } else {
      filename = `LHU_${registration.no_reg || "LAB"}.pdf`;
      pdfPublicUrl = `${process.env.BASE_URL || "https://lims.labkesmas-aceh.go.id"}/public/results/${filename}`;
    }

    const wahaResult = await sendLhuPdfNotification(
      registration,
      pdfPublicUrl,
      filename,
      customSession,
    );

    if (!wahaResult) {
      await prisma.registrations.update({
        where: { id: parseInt(id) },
        data: {
          wa_lhu_status: "failed",
          wa_lhu_sent_at: new Date(),
        },
      });

      return res.status(500).json({
        success: false,
        message:
          "Gagal mengirim pesan WhatsApp. Cek nomor HP pasien atau koneksi WAHA.",
      });
    }

    const currentCount = registration.wa_sent_count || 0;
    await prisma.registrations.update({
      where: { id: parseInt(id) },
      data: {
        wa_lhu_status: "success",
        wa_lhu_sent_at: new Date(),
        wa_sent_count: currentCount + 1,
        last_wa_sent_at: new Date(),
      },
    });

    return res.json({
      success: true,
      message: `File LHU (${filename}) berhasil dikirim ke WhatsApp pasien!`,
      data: wahaResult,
    });
  } catch (err) {
    console.error("Error Send WA Manual:", err);
    try {
      await prisma.registrations.update({
        where: { id: parseInt(req.params.id) },
        data: {
          wa_lhu_status: "failed",
          wa_lhu_sent_at: new Date(),
        },
      });
    } catch (dbErr) {
      console.error("Gagal update status wa_lhu_status failed:", dbErr);
    }

    return res.status(500).json({
      success: false,
      message: "Server error saat mengirim WhatsApp",
    });
  }
};
