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
    const logs = await prisma.login_logs.findMany({
      include: {
        users: {
          select: {
            fullname: true,
            username: true,
            role: true,
            roles: {
              select: { role: true },
            },
            master_instalasi: {
              select: { nama_instalasi: true },
            },
          },
        },
      },
      orderBy: { created_at: "desc" },
      take: 100,
    });

    return logs.map((log) => {
      if (!log.users) return log;

      // SINKRONISASI DUAL-ROLE HANDLING UNTUK OUTPUT LOG
      let rolesArray = [];
      if (
        log.users.roles &&
        Array.isArray(log.users.roles) &&
        log.users.roles.length > 0
      ) {
        rolesArray = log.users.roles.map((r) => r.role);
      } else if (log.users.role) {
        rolesArray = [log.users.role];
      } else {
        rolesArray = ["input"];
      }

      return {
        ...log,
        users: {
          ...log.users,
          roles: rolesArray,
        },
      };
    });
  }

  static async getAccLogs() {
    return await prisma.registrations.findMany({
      select: {
        id: true,
        no_sampel_lab: true,
        nama_pasien: true,
        created_at: true,
        petugas_input: true,
        petugas_sampling: true,
        waktu_sampling: true,
        pemeriksa: true,
        waktu_pengambilan: true,
        verifikator: true,
        verified_at: true,
        validator: true,
        validated_at: true,
        wa_reg_status: true,
        wa_reg_sent_at: true,
        wa_lhu_status: true,
        wa_lhu_sent_at: true,
        wa_sent_count: true,
        last_wa_sent_at: true,
      },
      orderBy: { created_at: "desc" },
      take: 100,
    });
  }
}

module.exports = LogModel;
