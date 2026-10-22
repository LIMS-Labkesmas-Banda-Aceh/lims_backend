const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

class LogModel {
  static async createLoginLog(userId, ipAddress, userAgent) {
    return await prisma.login_logs.create({
      data: {
        user_id: Number(userId),
        ip_address: ipAddress || null,
        user_agent: userAgent || null,
        status: "SUCCESS",
      },
    });
  }

  static async getLoginLogs() {
    return await prisma.login_logs.findMany({
      include: {
        users: {
          select: {
            fullname: true,
            username: true,
            role: true,
            master_instalasi: {
              select: { nama_instalasi: true },
            },
          },
        },
      },
      orderBy: { created_at: "desc" },
      take: 100,
    });
  }

  // Ambil lengkap dengan tanggal & jam di tiap tahap
  static async getAccLogs() {
    return await prisma.registrations.findMany({
      select: {
        id: true,
        no_sampel_lab: true,
        nama_pasien: true,
        created_at: true, // Waktu Registrasi Sampel
        petugas_input: true, // Petugas Input
        pemeriksa: true, // Petugas Sampling
        waktu_pengambilan: true, // Waktu Pengambilan Sampel
        verifikator: true, // Petugas Verifikator
        verified_at: true, // Waktu Verifikasi
        validator: true, // Dokter / Validator
        validated_at: true, // Waktu Validasi
      },
      orderBy: { created_at: "desc" },
      take: 100,
    });
  }
}

module.exports = LogModel;
