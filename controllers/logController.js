// controllers/logController.js
const LogModel = require("../models/logModel");

exports.getLoginLogs = async (req, res) => {
  try {
    const logs = await LogModel.getLoginLogs();
    res.json({
      success: true,
      data: logs,
    });
  } catch (err) {
    console.error("Error getting login logs:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};

exports.getAccLogs = async (req, res) => {
  try {
    const logs = await LogModel.getAccLogs();
    res.json({
      success: true,
      data: logs,
    });
  } catch (err) {
    console.error("Error getting ACC logs:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};
