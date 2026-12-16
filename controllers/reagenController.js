const ReagenModel = require("../models/reagenModel");

const ReagenController = {
  async getAll(req, res) {
    try {
      const { instalasi_id, kategori, include_inactive } = req.query;
      const data = await ReagenModel.getAll({
        instalasi_id,
        kategori,
        include_inactive: include_inactive === "true",
      });
      res.json({ success: true, data });
    } catch (error) {
      console.error("Error getAll reagen:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Gagal mengambil data inventaris reagen",
      });
    }
  },

  async getRecap(req, res) {
    try {
      const { startDate, endDate, bagian_instalasi, kategori } = req.query;
      const recap = await ReagenModel.getRecap({
        startDate,
        endDate,
        bagian_instalasi,
        kategori,
      });
      res.json({ success: true, data: recap });
    } catch (error) {
      console.error("Error getRecap reagen:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Gagal mengambil data rekapitulasi gudang",
      });
    }
  },

  async withdrawStock(req, res) {
    try {
      const petugasGudangId = req.user?.id || null;
      const log = await ReagenModel.withdrawStock(
        req.params.id,
        req.body,
        petugasGudangId,
      );
      res.status(201).json({
        success: true,
        message: `Pengambilan barang oleh ${log.nama_pengambil} (${log.bagian_instalasi}) berhasil dicatat`,
        data: log,
      });
    } catch (error) {
      console.error("Error withdrawStock reagen:", error);
      res.status(400).json({
        success: false,
        message: error.message || "Gagal mencatat pengambilan barang",
      });
    }
  },

  async getAlerts(req, res) {
    try {
      const days = Number(req.query.days || 60);
      const data = await ReagenModel.getAlerts(days);
      res.json({ success: true, data });
    } catch (error) {
      console.error("Error getAlerts reagen:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Gagal memuat peringatan stok reagen",
      });
    }
  },

  async getById(req, res) {
    try {
      const data = await ReagenModel.findById(req.params.id);
      if (!data) {
        return res
          .status(404)
          .json({ success: false, message: "Reagen tidak ditemukan" });
      }
      res.json({ success: true, data });
    } catch (error) {
      console.error("Error getById reagen:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Gagal mengambil detail reagen",
      });
    }
  },

  async create(req, res) {
    try {
      const { nama_reagen, satuan } = req.body;
      if (!nama_reagen || !satuan) {
        return res.status(400).json({
          success: false,
          message: "Nama reagen dan satuan wajib diisi",
        });
      }

      const petugasId = req.user?.id || null;
      const created = await ReagenModel.create(req.body, petugasId);
      res.status(201).json({
        success: true,
        message: "Katalog reagen berhasil ditambahkan",
        data: created,
      });
    } catch (error) {
      console.error("Error create reagen:", error);
      res.status(400).json({
        success: false,
        message:
          error.code === "P2002"
            ? "Kode reagen sudah terdaftar"
            : error.message || "Gagal menyimpan reagen",
      });
    }
  },

  async update(req, res) {
    try {
      const updated = await ReagenModel.update(req.params.id, req.body);
      res.json({
        success: true,
        message: "Data reagen berhasil diperbarui",
        data: updated,
      });
    } catch (error) {
      console.error("Error update reagen:", error);
      res.status(400).json({
        success: false,
        message: error.message || "Gagal memperbarui data reagen",
      });
    }
  },

  async addStock(req, res) {
    try {
      const petugasId = req.user?.id || null;
      const batch = await ReagenModel.addStockBatch(
        req.params.id,
        req.body,
        petugasId,
      );
      res.status(201).json({
        success: true,
        message: `Stok masuk Lot ${batch.no_lot} berhasil ditambahkan`,
        data: batch,
      });
    } catch (error) {
      console.error("Error addStock reagen:", error);
      res.status(400).json({
        success: false,
        message: error.message || "Gagal menambahkan stok masuk",
      });
    }
  },

  async adjustStock(req, res) {
    try {
      const petugasId = req.user?.id || null;
      const log = await ReagenModel.adjustStock(
        req.params.id,
        req.body,
        petugasId,
      );
      res.json({
        success: true,
        message: "Penyesuaian stok berhasil dicatat",
        data: log,
      });
    } catch (error) {
      console.error("Error adjustStock reagen:", error);
      res.status(400).json({
        success: false,
        message: error.message || "Gagal menyesuaikan stok",
      });
    }
  },

  async getLogs(req, res) {
    try {
      const { reagen_id, limit } = req.query;
      const logs = await ReagenModel.getLogs({ reagen_id, limit });
      res.json({ success: true, data: logs });
    } catch (error) {
      console.error("Error getLogs reagen:", error);
      res.status(500).json({
        success: false,
        message: error.message || "Gagal mengambil riwayat mutasi stok",
      });
    }
  },

  async delete(req, res) {
    try {
      await ReagenModel.delete(req.params.id);
      res.json({
        success: true,
        message: "Reagen berhasil dinonaktifkan dari katalog",
      });
    } catch (error) {
      console.error("Error delete reagen:", error);
      res.status(400).json({
        success: false,
        message: error.message || "Gagal menghapus reagen",
      });
    }
  },

  // GET /api/reagen/public/items (Tanpa Login - Untuk Form Scan QR)
  async getPublicItems(req, res) {
    try {
      const items = await ReagenModel.getAll({
        instalasi_id: "all",
        kategori: "all",
        include_inactive: false,
      });

      const availableItems = (items || []).filter(
        (item) => Number(item.stok_saat_ini) > 0,
      );

      res.json({ success: true, data: availableItems });
    } catch (error) {
      console.error("Error getPublicItems reagen:", error);
      res.status(500).json({
        success: false,
        message: "Gagal memuat daftar barang gudang.",
      });
    }
  },

  // POST /api/reagen/public/withdraw (Tanpa Login - Pengambilan via Scan QR)
  async publicWithdrawStock(req, res) {
    try {
      const {
        reagen_id,
        batch_id,
        jumlah,
        nama_pengambil,
        bagian_instalasi,
        catatan,
      } = req.body;

      if (!reagen_id) {
        return res.status(400).json({
          success: false,
          message: "Silakan pilih barang yang akan diambil.",
        });
      }

      if (!nama_pengambil || !bagian_instalasi) {
        return res.status(400).json({
          success: false,
          message: "Nama pengambil dan bagian/instalasi wajib diisi.",
        });
      }

      if (!jumlah || Number(jumlah) <= 0) {
        return res.status(400).json({
          success: false,
          message: "Jumlah pengambilan harus lebih dari 0.",
        });
      }

      const log = await ReagenModel.withdrawStock(
        Number(reagen_id),
        {
          batch_id: batch_id || null,
          jumlah: Number(jumlah),
          nama_pengambil: nama_pengambil.trim(),
          bagian_instalasi: bagian_instalasi.trim(),
          catatan: catatan ? `[QR Gudang] ${catatan.trim()}` : "[QR Gudang]",
        },
        null,
      );

      res.status(201).json({
        success: true,
        message: `Pengambilan barang oleh ${log.nama_pengambil} (${log.bagian_instalasi}) berhasil dicatat`,
        data: log,
      });
    } catch (error) {
      console.error("Error publicWithdrawStock reagen:", error);
      res.status(400).json({
        success: false,
        message: error.message || "Gagal mencatat pengambilan barang.",
      });
    }
  },
};

module.exports = ReagenController;
