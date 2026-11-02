const prisma = require("../config/prisma");
const bcrypt = require("bcryptjs");

// Helper function untuk memformat output roles menjadi Array of Strings (misal: ["input", "lab"])
const formatUserWithRoles = (user) => {
  if (!user) return null;
  const { roles, ...userData } = user;
  return {
    ...userData,
    roles: roles ? roles.map((r) => r.role) : [],
  };
};

const UserModel = {
  async createUser({
    username,
    password,
    fullname,
    roles = ["input"], // Menerima array roles
    instalasi_id = null,
  }) {
    const hash = await bcrypt.hash(password, 10);

    // Pastikan roles berupa Array
    const roleList = Array.isArray(roles) ? roles : [roles];

    const user = await prisma.users.create({
      data: {
        username,
        password: hash,
        fullname,
        instalasi_id: instalasi_id ? Number(instalasi_id) : null,
        roles: {
          create: roleList.map((role) => ({ role })),
        },
      },
      include: {
        roles: true,
        master_instalasi: true,
      },
    });

    return formatUserWithRoles(user);
  },

  async findByUsername(username) {
    const user = await prisma.users.findFirst({
      where: { username },
      include: {
        roles: true,
        master_instalasi: true,
      },
    });
    return formatUserWithRoles(user);
  },

  async findByUsernameWithPassword(username) {
    // Digunakan khusus untuk verifikasi password saat Login
    const user = await prisma.users.findFirst({
      where: { username },
      include: {
        roles: true,
        master_instalasi: true,
      },
    });
    if (!user) return null;
    const roles = user.roles ? user.roles.map((r) => r.role) : [];
    return { ...user, roles };
  },

  async findById(id) {
    const user = await prisma.users.findUnique({
      where: { id: Number(id) },
      select: {
        id: true,
        username: true,
        fullname: true,
        instalasi_id: true,
        master_instalasi: true,
        created_at: true,
        roles: {
          select: { role: true },
        },
      },
    });
    return formatUserWithRoles(user);
  },

  async comparePassword(plain, hashed) {
    return await bcrypt.compare(plain, hashed);
  },

  async getAllUsers() {
    const users = await prisma.users.findMany({
      select: {
        id: true,
        username: true,
        fullname: true,
        instalasi_id: true,
        master_instalasi: true,
        created_at: true,
        roles: {
          select: { role: true },
        },
      },
      orderBy: { created_at: "desc" },
    });

    return users.map(formatUserWithRoles);
  },

  async updateUser(id, data) {
    const updateData = {};
    if (data.fullname !== undefined) updateData.fullname = data.fullname;
    if (data.username !== undefined) updateData.username = data.username;

    if (data.password) {
      updateData.password = await bcrypt.hash(data.password, 10);
    }

    if (data.instalasi_id !== undefined) {
      updateData.instalasi_id = data.instalasi_id
        ? Number(data.instalasi_id)
        : null;
    }

    // Tangani update roles jika dikirimkan
    if (data.roles !== undefined) {
      const roleList = Array.isArray(data.roles) ? data.roles : [data.roles];

      // Reset role lama lalu masukkan role baru secara tertata
      updateData.roles = {
        deleteMany: {}, // Hapus semua relasi role saat ini di tabel pivot user_roles
        create: roleList.map((role) => ({ role })),
      };
    }

    await prisma.users.update({
      where: { id: Number(id) },
      data: updateData,
    });

    return this.findById(id);
  },

  async deleteUser(id) {
    return await prisma.users.delete({
      where: { id: Number(id) },
    });
  },
};

module.exports = UserModel;
