const jwt = require("jsonwebtoken");
require("dotenv").config();
const UserModel = require("../models/userModel");

exports.authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
      return res.status(401).json({
        success: false,
        message: "Token diperlukan",
      });
    }

    const token = authHeader.split(" ")[1];

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Token tidak valid",
      });
    }

    const payload = jwt.verify(
      token,
      process.env.JWT_SECRET || "your-secret-key",
    );

    // Ambil user dari database
    const user = await UserModel.findById(payload.id);
    if (!user) {
      return res.status(401).json({
        success: false,
        message: "User tidak ditemukan",
      });
    }

    // SINKRONISASI ROLE (DUAL-ROLE HANDLING):
    let rolesArray = [];

    if (user.roles && Array.isArray(user.roles) && user.roles.length > 0) {
      rolesArray = user.roles.map((r) => (typeof r === "object" ? r.role : r));
    } else if (user.role) {
      rolesArray = [user.role];
    } else {
      rolesArray = ["input"];
    }

    req.user = {
      id: user.id,
      username: user.username,
      fullname: user.fullname,
      roles: rolesArray,
      role: rolesArray[0] || "input",
      instalasi_id: user.instalasi_id,
    };

    next();
  } catch (err) {
    console.error("Auth error:", err);

    if (err.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Token telah kadaluarsa",
      });
    }

    if (err.name === "JsonWebTokenError") {
      return res.status(401).json({
        success: false,
        message: "Token tidak valid",
      });
    }

    return res.status(401).json({
      success: false,
      message: "Autentikasi gagal",
    });
  }
};

exports.authorize = (allowedRoles = []) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Tidak terautentikasi",
      });
    }

    if (allowedRoles.length === 0) {
      return next();
    }

    // Baca req.user.roles (Array) atau fallback ke req.user.role (String)
    const userRoles = req.user.roles || (req.user.role ? [req.user.role] : []);

    // 🔒 SINKRONISASI ALIASING SUB-ROLE LENGKAP
    const hasPermission = userRoles.some((userRole) => {
      if (userRole === "admin") return true;
      if (allowedRoles.includes(userRole)) return true;

      // Aliasing untuk Route Induk 'lab' (Diakses oleh lab, lab_input, & lab_verifikator)
      if (allowedRoles.includes("lab")) {
        return ["lab", "lab_input", "lab_verifikator"].includes(userRole);
      }

      // 4. Aliasing untuk Route Induk 'validator' (Diakses oleh validator & lab_verifikator)
      if (allowedRoles.includes("validator")) {
        return ["validator", "lab_verifikator"].includes(userRole);
      }

      return false;
    });

    if (hasPermission) {
      return next();
    }

    return res.status(403).json({
      success: false,
      message: `Akses ditolak. Anda tidak memiliki hak akses yang sesuai.`,
    });
  };
};
