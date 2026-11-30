// Small, dependency-free input validators shared by the controllers.

// Firestore document IDs we generate are 20 alphanumeric chars; allow a
// slightly wider safe set but never "/" or "." (path tricks).
export const isValidId = (id) =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);

// Returns a trimmed string within [1, max] chars, or null if invalid.
export const cleanName = (value, max = 100) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length < 1 || trimmed.length > max) return null;
  return trimmed;
};

// Returns a finite price between 0 and max (2 decimals), or null if invalid.
export const parsePrice = (value, max = 100000) => {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return Math.round(n * 100) / 100;
};

// Returns an integer quantity between 1 and max, or null if invalid.
export const parseQuantity = (value, max = 99) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) return null;
  return n;
};

export const parseBool = (value) => value === true || value === "true";

// The browser-declared mimetype can be faked, so also check the file's
// real signature (magic bytes).
export const looksLikeImage = (buffer, mimetype) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;

  if (mimetype === "image/jpeg") {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }

  if (mimetype === "image/png") {
    return buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    );
  }

  if (mimetype === "image/webp") {
    return (
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }

  return false;
};