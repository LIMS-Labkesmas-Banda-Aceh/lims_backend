// backend/src/utils/testAnalyzer.js

const normalizeString = (str) => {
  if (str === null || str === undefined) return "";
  return String(str).trim().replace(/[–—]/g, "-").replace(/,/g, ".");
};

const getValidReference = (testObj) => {
  if (!testObj) return "-";

  if (typeof testObj === "string") {
    const cleanStr = testObj.trim();
    if (
      cleanStr === "" ||
      cleanStr === "-" ||
      cleanStr.toLowerCase().includes("lihat parameter")
    ) {
      return "-";
    }
    return testObj;
  }

  const candidates = [
    testObj.deskripsi_rujukan,
    testObj.range_normal,
    testObj.nilai_rujukan,
    testObj.rujukan_manual,
    testObj.formula_khusus,
  ];

  const valid = candidates.find(
    (val) =>
      val !== null &&
      val !== undefined &&
      String(val).trim() !== "" &&
      String(val).trim() !== "-" &&
      !String(val).toLowerCase().includes("lihat parameter"),
  );

  return valid || "-";
};

/**
 * Parser konfigurasi JSON atau string biasa
 */
const parseRefConfig = (rujukanInput) => {
  try {
    const rujukanString =
      typeof rujukanInput === "object"
        ? getValidReference(rujukanInput)
        : rujukanInput;

    if (!rujukanString || String(rujukanString).trim() === "") {
      return { jenis: "teks", teks_bebas: "-" };
    }

    let minified;
    if (typeof rujukanString === "string") {
      if (!rujukanString.trim().startsWith("{")) {
        return { jenis: "teks", teks_bebas: rujukanString };
      }
      try {
        minified = JSON.parse(rujukanString);
      } catch (e) {
        return { jenis: "teks", teks_bebas: rujukanString };
      }
    } else {
      minified = rujukanString;
    }

    if (minified.jenis) return minified;

    if (minified.j === "kan" || minified.jenis === "kuantitatif") {
      const parsed = {
        jenis: "kuantitatif",
        is_multi: minified.m || minified.bg || minified.is_multi || false,
        kuantitatif: {
          umum: minified.u ||
            minified.kuantitatif?.umum || { min: "", max: "" },
          custom_refs: [],
        },
      };

      const rawRefs = minified.r || minified.kuantitatif?.custom_refs;
      if (minified.bg !== undefined) {
        if (minified.L)
          parsed.kuantitatif.custom_refs.push({
            label: "Laki-laki",
            min: minified.L.min,
            max: minified.L.max,
          });
        if (minified.P)
          parsed.kuantitatif.custom_refs.push({
            label: "Perempuan",
            min: minified.P.min,
            max: minified.P.max,
          });
      } else if (rawRefs && Array.isArray(rawRefs)) {
        parsed.kuantitatif.custom_refs = rawRefs.map((ref) => ({
          label: ref.l || ref.label,
          min: ref.mn !== undefined ? ref.mn : ref.min,
          max: ref.mx !== undefined ? ref.mx : ref.max,
        }));
      }
      return parsed;
    } else if (minified.j === "kal" || minified.jenis === "kualitatif") {
      return {
        jenis: "kualitatif",
        kualitatif: {
          opsi: minified.o || minified.kualitatif?.opsi || "Negatif, Positif",
          normal: minified.n || minified.kualitatif?.normal || "Negatif",
        },
      };
    } else if (minified.j === "txt" || minified.jenis === "teks") {
      return {
        jenis: "teks",
        teks_bebas: minified.v || minified.teks_bebas || "-",
      };
    }

    return { jenis: "teks", teks_bebas: String(rujukanString) };
  } catch {
    return { jenis: "teks", teks_bebas: "-" };
  }
};

/**
 * Format string rentang untuk tampilan laporan PDF backend
 * Menggunakan filter gender (L/P) otomatis jika tersedia
 */
const getDisplayRefRange = (configInput, gender) => {
  const refVal =
    typeof configInput === "object"
      ? getValidReference(configInput)
      : configInput;

  const config = parseRefConfig(refVal);
  if (!config) return "-";
  if (config.jenis === "teks") return config.teks_bebas || "-";
  if (config.jenis === "kualitatif")
    return `Normal: ${config.kualitatif?.normal || "-"}`;

  if (config.jenis === "kuantitatif") {
    if (config.is_multi && config.kuantitatif?.custom_refs?.length > 0) {
      const refs = config.kuantitatif.custom_refs;

      if (gender) {
        const g = String(gender).toUpperCase().trim();
        const mappedRef = refs.find((r) => {
          const lbl = (r.label || "").toLowerCase().trim();
          if (
            g === "L" &&
            (lbl.includes("laki") ||
              lbl.includes("pria") ||
              lbl === "l" ||
              lbl === "lk")
          )
            return true;
          if (
            g === "P" &&
            (lbl.includes("perem") ||
              lbl.includes("wanita") ||
              lbl === "p" ||
              lbl === "pr")
          )
            return true;
          return false;
        });

        if (
          mappedRef &&
          mappedRef.min !== undefined &&
          mappedRef.max !== undefined &&
          (mappedRef.min !== "" || mappedRef.max !== "")
        ) {
          return `${mappedRef.label}: ${mappedRef.min} - ${mappedRef.max}`;
        }
      }

      return refs
        .map((ref) => `${ref.label}: ${ref.min}-${ref.max}`)
        .join(" | ");
    }

    const target = config.kuantitatif?.umum;
    if (
      target &&
      target.min !== undefined &&
      target.min !== "" &&
      target.max !== undefined &&
      target.max !== ""
    ) {
      return `${target.min} - ${target.max}`;
    }
  }
  return typeof refVal === "string" ? refVal : "-";
};

/**
 * Analisis Hasil laboratorium di Backend (Untuk menentukan penandaan abnormal/flag di database & PDF)
 */
const smartAnalyzeResult = (nilai, configInput, gender) => {
  if (nilai === null || nilai === undefined || String(nilai).trim() === "") {
    return "normal";
  }

  const refVal =
    typeof configInput === "object"
      ? getValidReference(configInput)
      : configInput;

  if (!refVal || String(refVal).toLowerCase().includes("lihat parameter")) {
    return "normal";
  }

  const valNum = parseFloat(normalizeString(nilai));
  if (isNaN(valNum)) return "normal";

  const config = parseRefConfig(refVal);

  // 1. Analisis Kualitatif
  if (config.jenis === "kualitatif") {
    const valStr = String(nilai).trim().toLowerCase();
    const expected = String(config.kualitatif?.normal || "")
      .trim()
      .toLowerCase();
    return valStr !== expected ? "abnormal" : "normal";
  }

  // 2. Analisis Kuantitatif (JSON Format)
  if (config.jenis === "kuantitatif") {
    let target = config.kuantitatif?.umum;

    if (config.is_multi && config.kuantitatif?.custom_refs) {
      const refs = config.kuantitatif.custom_refs;
      const mappedRef = refs.find((r) => {
        const lbl = (r.label || "").toLowerCase().trim();
        if (
          gender === "L" &&
          (lbl.includes("laki") ||
            lbl.includes("pria") ||
            lbl === "l" ||
            lbl === "lk")
        )
          return true;
        if (
          gender === "P" &&
          (lbl.includes("perem") ||
            lbl.includes("wanita") ||
            lbl === "p" ||
            lbl === "pr")
        )
          return true;
        return false;
      });
      if (mappedRef) target = mappedRef;
    }

    if (
      target &&
      target.min !== undefined &&
      target.min !== "" &&
      target.max !== undefined &&
      target.max !== ""
    ) {
      const minVal = parseFloat(normalizeString(target.min));
      const maxVal = parseFloat(normalizeString(target.max));

      if (!isNaN(minVal) && valNum < minVal) return "low";
      if (!isNaN(maxVal) && valNum > maxVal) return "high";
      if (!isNaN(minVal) && !isNaN(maxVal)) return "normal";
    }
  }

  // 3. Fallback: Analisis Rentang Teks Bebas / Plain Text (misal "4 - 11", "3,5 - 5", "< 10")
  let rujukanStr = "";
  if (typeof configInput === "object") {
    rujukanStr = normalizeString(getValidReference(configInput));
  } else {
    rujukanStr = normalizeString(config.teks_bebas || refVal);
  }

  if (rujukanStr.startsWith("≤") || rujukanStr.startsWith("<=")) {
    const maxVal = parseFloat(rujukanStr.replace(/^<=|^≤/, "").trim());
    if (!isNaN(maxVal) && valNum > maxVal) return "high";
  } else if (rujukanStr.startsWith("<")) {
    const maxVal = parseFloat(rujukanStr.replace("<", "").trim());
    if (!isNaN(maxVal) && valNum >= maxVal) return "high";
  } else if (rujukanStr.startsWith("≥") || rujukanStr.startsWith(">=")) {
    const minVal = parseFloat(rujukanStr.replace(/^>=|^≥/, "").trim());
    if (!isNaN(minVal) && valNum < minVal) return "low";
  } else if (rujukanStr.startsWith(">")) {
    const minVal = parseFloat(rujukanStr.replace(">", "").trim());
    if (!isNaN(minVal) && valNum <= minVal) return "low";
  } else if (rujukanStr.includes("-")) {
    const matches = rujukanStr.match(/([\d\.]+)\s*-\s*([\d\.]+)/);
    if (matches) {
      const minVal = parseFloat(matches[1]);
      const maxVal = parseFloat(matches[2]);
      if (!isNaN(minVal) && valNum < minVal) return "low";
      if (!isNaN(maxVal) && valNum > maxVal) return "high";
    }
  }

  return "normal";
};

module.exports = {
  normalizeString,
  getValidReference,
  parseRefConfig,
  getDisplayRefRange,
  smartAnalyzeResult,
};
