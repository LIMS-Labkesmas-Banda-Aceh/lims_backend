const UserModel = require("../models/userModel");
const LogModel = require("../models/logModel");
const jwt = require("jsonwebtoken");
require("dotenv").config();

exports.register = async (req, res) => {
  try {
    const { username, password, fullname, roles, role, instalasi_id } =
      req.body;

    if (!username || !password || !fullname) {
      return res.status(400).json({
        success: false,
        message: "Username, password, dan fullname diperlukan",
      });
    }

    // Cek apakah user sudah ada
    const existing = await UserModel.findByUsername(username);
    if (existing) {
      return res.status(409).json({
        success: false,
        message: "Username sudah digunakan",
      });
    }

    // Normalisasi input 'roles' (array) atau 'role' (fallback string)
    let userRoles = roles || (role ? [role] : ["input"]);
    if (!Array.isArray(userRoles)) userRoles = [userRoles];

    // Cek jika mengandung role 'lab'
    const isLabUser = userRoles.includes("lab");

    const user = await UserModel.createUser({
      username,
      password,
      fullname,
      roles: userRoles,
      //Pastikan instalasi_id di-parse ke Number jika ada nilainya
      instalasi_id:
        isLabUser &&
        instalasi_id !== undefined &&
        instalasi_id !== "" &&
        instalasi_id !== null
          ? Number(instalasi_id)
          : null,
    });

    res.status(201).json({
      success: true,
      message: "User created successfully",
      data: user, // Mengembalikan data lengkap user yang sudah diformat dari model
    });
  } catch (err) {
    console.error("Error registering user:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.login = async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username dan password diperlukan",
      });
    }

    // Ambil data user beserta hash password-nya
    const user = await UserModel.findByUsernameWithPassword(username);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    const match = await UserModel.comparePassword(password, user.password);
    if (!match) {
      return res.status(401).json({
        success: false,
        message: "Username atau password salah",
      });
    }

    // Log login
    try {
      const ipAddress =
        req.ip || req.headers["x-forwarded-for"] || req.socket.remoteAddress;
      const userAgent = req.headers["user-agent"];
      await LogModel.createLoginLog(user.id, ipAddress, userAgent);
    } catch (logErr) {
      console.error("Gagal mencatat log login:", logErr);
    }

    // Payload JWT menyimpan array `roles`
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        fullname: user.fullname,
        roles: user.roles, // Array of strings: ["input", "kasir"]
        instalasi_id: user.instalasi_id,
      },
      process.env.JWT_SECRET || "your-secret-key",
      { expiresIn: "8h" },
    );

    res.json({
      success: true,
      message: "Login berhasil",
      data: {
        token: token,
        user: {
          id: user.id,
          username: user.username,
          fullname: user.fullname,
          roles: user.roles,
          instalasi_id: user.instalasi_id,
        },
      },
    });
  } catch (err) {
    console.error("Error logging in:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.getProfile = async (req, res) => {
  try {
    const user = req.user;
    res.json({
      success: true,
      data: {
        id: user.id,
        username: user.username,
        fullname: user.fullname,
        roles: user.roles || [],
        instalasi_id: user.instalasi_id,
      },
    });
  } catch (err) {
    console.error("Error getting profile:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.getAllUsers = async (req, res) => {
  try {
    const users = await UserModel.getAllUsers();
    res.json({
      success: true,
      data: users,
      count: users.length,
    });
  } catch (err) {
    console.error("Error getting users:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const data = req.body;

    const currentUser = await UserModel.findById(id);
    if (!currentUser) {
      return res
        .status(404)
        .json({ success: false, message: "User tidak ditemukan" });
    }

    // Normalisasi roles
    let rolesToCheck = currentUser.roles;
    if (data.roles) {
      rolesToCheck = Array.isArray(data.roles) ? data.roles : [data.roles];
      data.roles = rolesToCheck;
    } else if (data.role) {
      rolesToCheck = [data.role];
      data.roles = rolesToCheck;
    }

    // Jika tidak ada role 'lab', instalasi_id harus null
    if (!rolesToCheck.includes("lab")) {
      data.instalasi_id = null;
    } else if (data.instalasi_id !== undefined && data.instalasi_id !== "") {
      data.instalasi_id = data.instalasi_id ? Number(data.instalasi_id) : null;
    }

    const user = await UserModel.updateUser(id, data);
    res.json({
      success: true,
      message: "User updated successfully",
      data: user,
    });
  } catch (err) {
    console.error("Error updating user:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const userId = req.user.id;
    const { username, fullname, password } = req.body;

    const updateData = {};
    if (fullname) updateData.fullname = fullname;
    if (username) updateData.username = username;
    if (password) updateData.password = password;

    const user = await UserModel.updateUser(userId, updateData);

    res.json({
      success: true,
      message: "Profil berhasil diperbarui",
      data: user,
    });
  } catch (err) {
    console.error("Error updating profile:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

exports.deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    if (req.user.id == id) {
      return res.status(400).json({
        success: false,
        message: "Tidak dapat menghapus akun sendiri saat sedang login",
      });
    }

    await UserModel.deleteUser(id);

    res.json({
      success: true,
      message: "User deleted successfully",
    });
  } catch (err) {
    console.error("Error deleting user:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};
