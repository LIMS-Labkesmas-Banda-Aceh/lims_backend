const axios = require("axios");

const WAHA_URL = process.env.WAHA_URL || "https://wa.labkesmas-aceh.go.id";
const WAHA_API_KEY = process.env.WAHA_API_KEY; 
const WAHA_SESSION = "session_BLKM_BandaAceh";

async function sendWhatsAppMessage(toPhone, message) {
  try {
    // Format nomor telepon ke format WAHA (misal: 0812... -> 62812...@c.us)
    let formattedPhone = toPhone.replace(/[^0-9]/g, "");
    if (formattedPhone.startsWith("0")) {
      formattedPhone = "62" + formattedPhone.slice(1);
    }
    const chatId = `${formattedPhone}@c.us`;

    const response = await axios.post(
      `${WAHA_URL}/api/sendText`,
      {
        chatId: chatId,
        text: message,
        session: WAHA_SESSION,
      },
      {
        headers: {
          "Content-Type": "application/json",
          "X-Api-Key": WAHA_API_KEY, // Sesuaikan header auth jika WAHA kamu pakainya X-Api-Key / Authorization
        },
      },
    );

    return response.data;
  } catch (error) {
    console.error(
      "Gagal kirim pesan WAHA:",
      error.response?.data || error.message,
    );
    throw error;
  }
}

module.exports = { sendWhatsAppMessage };
