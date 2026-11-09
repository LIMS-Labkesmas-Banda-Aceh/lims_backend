// controllers/testController.js

import prisma from "../config/prisma.js";
import TestModel from "../models/testModel.js";
import RegistrationModel from "../models/registrationModel.js";
import {
  smartAnalyzeResult,
  getValidReference,
} from "../utils/testAnalyzer.js";

export const createTest = async (req, res) => {
  try {
    const { registrationId } = req.params;
    const { parameter_name, nilai, satuan, range_normal } = req.body;

    const registration = await RegistrationModel.findById(registrationId);
    if (!registration) {
      return res.status(404).json({
        success: false,
        message: "Data tidak ditemukan",
      });
    }

    if (registration.status === "terdaftar") {
      return res.status(400).json({
        success: false,
        message: "Sample must be received by lab first",
      });
    }

    const test = await TestModel.createTest(registrationId, {
      parameter_name,
      nilai,
      satuan,
      range_normal,
    });

    if (nilai) {
      await RegistrationModel.setStatus(registrationId, "proses");
    }

    res.status(201).json({
      success: true,
      message: "Test created successfully",
      data: test,
    });
  } catch (err) {
    console.error("Error creating test:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

export const getTestsForRegistration = async (req, res) => {
  try {
    const { registrationId } = req.params;
    const user = req.user;
    const userRoles = user?.roles || (user?.role ? [user.role] : []);

    const allowedRoles = [
      "lab",
      "lab_input",
      "lab_verifikator",
      "admin",
      "manajemen",
      "validator",
      "kepala_labkesmas",
    ];
    const hasAccess = userRoles.some((r) => allowedRoles.includes(r));

    if (user && !hasAccess) {
      return res.status(403).json({
        success: false,
        message: "Unauthorized access to test results",
      });
    }

    const registration = await RegistrationModel.findById(registrationId);
    if (!registration) {
      return res.status(404).json({
        success: false,
        message: "Registration not found",
      });
    }

    const tests = await TestModel.getTestsByRegistrationId(registrationId);

    res.json({
      success: true,
      data: tests,
      count: tests.length,
    });
  } catch (err) {
    console.error("Error getting tests:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
      error: process.env.NODE_ENV === "development" ? err.message : undefined,
    });
  }
};

export const updateTest = async (req, res) => {
  try {
    const { testId } = req.params;
    const data = req.body;

    const test = await TestModel.findById(testId);
    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Test not found",
      });
    }

    if (data.nilai) {
      data.status = "completed";
    }

    const updatedTest = await TestModel.updateTest(testId, data);

    const allTests = await TestModel.getTestsByRegistrationId(
      test.registration_id,
    );
    const allCompleted = allTests.every((t) => t.status === "completed");

    if (allCompleted) {
      await RegistrationModel.setStatus(test.registration_id, "proses");
    }

    res.json({
      success: true,
      message: "Test updated successfully",
      data: updatedTest,
    });
  } catch (err) {
    console.error("Error updating test:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

export const validateTest = async (req, res) => {
  try {
    const { testId } = req.params;
    const { validation_status, validation_note } = req.body;
    const user = req.user;

    if (!["approved", "rejected"].includes(validation_status)) {
      return res.status(400).json({
        success: false,
        message: 'validation_status must be "approved" or "rejected"',
      });
    }

    const test = await TestModel.findById(testId);
    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Test not found",
      });
    }

    const validatedTest = await TestModel.validateTest(testId, {
      validated_by: user.id,
      validation_status,
      validation_note,
    });

    const validationStats = await TestModel.areAllTestsValidated(
      test.registration_id,
    );

    if (validationStats.approved === validationStats.total) {
      await RegistrationModel.setStatus(test.registration_id, "tervalidasi");
    } else if (validationStats.rejected > 0) {
      await RegistrationModel.setStatus(test.registration_id, "proses");
    }

    res.json({
      success: true,
      message: "Test validation updated",
      data: validatedTest,
    });
  } catch (err) {
    console.error("Error validating test:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

export const deleteTest = async (req, res) => {
  try {
    const { testId } = req.params;

    const test = await TestModel.findById(testId);
    if (!test) {
      return res.status(404).json({
        success: false,
        message: "Test not found",
      });
    }

    await prisma.registration_tests.delete({
      where: { id: Number(testId) },
    });

    res.json({
      success: true,
      message: "Test deleted successfully",
    });
  } catch (err) {
    console.error("Error deleting test:", err);
    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
};

export const updateTestResult = async (req, res) => {
  try {
    const { testId } = req.params;
    const { nilai } = req.body;
    const user = req.user;
    const userRoles = user?.roles || [];

    const currentTest = await TestModel.findById(testId);
    if (!currentTest) {
      return res
        .status(404)
        .json({ success: false, message: "Data tes tidak ditemukan" });
    }

    // Jika user bertindak sebagai LAB (dan bukan admin), batasi instalasinya
    const isLabUser = userRoles.some((r) =>
      ["lab", "lab_input", "lab_verifikator"].includes(r),
    );

    if (isLabUser && !userRoles.includes("admin") && user.instalasi_id) {
      const master = await prisma.master_pemeriksaan.findFirst({
        where: { nama_pemeriksaan: currentTest.pemeriksaan_name },
      });

      if (
        master &&
        master.instalasi_id !== null &&
        master.instalasi_id !== user.instalasi_id
      ) {
        return res.status(403).json({
          success: false,
          message:
            "Akses Ditolak. Anda tidak berhak mengisi hasil pemeriksaan untuk instalasi lain.",
        });
      }
    }

    // Ambil nilai rujukan valid (Fallback Bertingkat)
    let refConfig = getValidReference(currentTest);
    if (refConfig === "-") {
      const masterData = await prisma.master_pemeriksaan.findFirst({
        where: { nama_pemeriksaan: currentTest.pemeriksaan_name },
      });
      if (masterData) {
        refConfig = getValidReference(masterData);
      }
    }

    // Ambil data jenis kelamin pasien
    const registration = await RegistrationModel.findById(
      currentTest.registration_id,
    );
    const genderPasien = registration?.jenis_kelamin || "L";

    // Format input nilai (konversi koma ke titik)
    const formattedNilai =
      nilai !== null && nilai !== undefined
        ? String(nilai).replace(/,/g, ".")
        : "";

    // Analisis status flag berdasar gender pasien (low / high / abnormal / normal)
    const flagStatus = smartAnalyzeResult(
      formattedNilai,
      refConfig,
      genderPasien,
    );

    // Update item tes ini di database
    await TestModel.updateTest(testId, {
      nilai: formattedNilai,
      status: "completed",
      is_abnormal: flagStatus !== "normal",
      flag: flagStatus,
    });

    const regId = currentTest.registration_id;
    if (user && (user.fullname || user.username)) {
      const namaPemeriksa = user.fullname || user.username;

      await prisma.registrations.update({
        where: { id: Number(regId) },
        data: {
          pemeriksa: namaPemeriksa,
          waktu_pengambilan: new Date(),
          updated_at: new Date(),
        },
      });
    }

    // Cek seluruh tes untuk registrasi ini
    const allTests = await TestModel.getTestsByRegistrationId(regId);

    const isAllFinished = allTests.every((t) => {
      const val = t.id === Number(testId) ? formattedNilai : t.nilai;
      const hasValue = val !== null && String(val).trim() !== "";
      const isCompleted =
        t.status && String(t.status).toLowerCase() === "completed";

      return hasValue || isCompleted;
    });

    // Update status registrasi utama di database
    if (isAllFinished) {
      await RegistrationModel.setStatus(regId, "menunggu_verifikasi");
    } else {
      await RegistrationModel.setStatus(regId, "proses");
    }

    res.json({
      success: true,
      message: "Hasil tes tersimpan",
      flag: flagStatus,
      isAllFinished: isAllFinished,
      currentStatus: isAllFinished ? "menunggu_verifikasi" : "proses",
    });
  } catch (err) {
    console.error("Error updating test result:", err);
    res.status(500).json({ success: false, message: err.message });
  }
};
