import { db, bucket } from "../config/firebase.js";
import crypto from "crypto";
import {
  isValidId,
  cleanName,
  parsePrice,
  parseBool,
  looksLikeImage,
} from "../utils/validate.js";

const itemsCollection = db.collection("items");

const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const fail = (res, status, message) =>
  res.status(status).json({ success: false, message });

// Uploads an image under a server-generated name (the client's file name is
// never used in the storage path) and returns its URL + path.
const uploadImage = async (file) => {
  if (!looksLikeImage(file.buffer, file.mimetype)) {
    const error = new Error("Invalid image file");
    error.status = 400;
    throw error;
  }

  const extension = EXTENSIONS[file.mimetype];
  const fileName = `products/${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const storageFile = bucket.file(fileName);

  await storageFile.save(file.buffer, {
    metadata: {
      contentType: file.mimetype,
      cacheControl: "public, max-age=31536000, immutable",
    },
  });

  const [imageUrl] = await storageFile.getSignedUrl({
    action: "read",
    expires: "03-09-2035",
  });

  return { imageUrl, imagePath: fileName };
};

const categoryExists = async (categoryId) => {
  if (!isValidId(categoryId)) return false;
  const snap = await db.collection("categories").doc(categoryId).get();
  return snap.exists;
};

// CREATE ITEM
export const createItem = async (req, res) => {
  try {
    const { name, price, categoryId, available = true } = req.body || {};

    const cleanedName = cleanName(name);
    const cleanedPrice = parsePrice(price);

    if (!cleanedName || cleanedPrice === null || !categoryId) {
      return fail(
        res,
        400,
        "A valid name (max 100 characters), price and categoryId are required"
      );
    }

    // Category check and (optional) image upload run in parallel
    const [exists, image] = await Promise.all([
      categoryExists(categoryId),
      req.file ? uploadImage(req.file) : Promise.resolve({}),
    ]);

    if (!exists) {
      if (image.imagePath) {
        await bucket.file(image.imagePath).delete().catch(() => {});
      }
      return fail(res, 400, "Category does not exist");
    }

    const itemRef = await itemsCollection.add({
      name: cleanedName,
      price: cleanedPrice,
      categoryId,
      ...image,
      available: parseBool(available),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const newItem = await itemRef.get();

    res.status(201).json({
      success: true,
      message: "Item created successfully",
      item: { id: newItem.id, ...newItem.data() },
    });
  } catch (error) {
    console.error("Create item error:", error);
    fail(res, error.status || 500, error.status ? error.message : "Failed to create item");
  }
};

// GET ALL ITEMS
export const getItems = async (req, res) => {
  try {
    const snapshot = await itemsCollection.orderBy("createdAt", "desc").get();

    const items = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    res.json({ success: true, items });
  } catch (error) {
    console.error("Get items error:", error);
    fail(res, 500, "Failed to get items");
  }
};

// GET SINGLE ITEM
export const getItem = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) return fail(res, 400, "Invalid item id");

    const itemSnap = await itemsCollection.doc(id).get();

    if (!itemSnap.exists) return fail(res, 404, "Item not found");

    res.json({
      success: true,
      item: { id: itemSnap.id, ...itemSnap.data() },
    });
  } catch (error) {
    console.error("Get item error:", error);
    fail(res, 500, "Failed to get item");
  }
};

// UPDATE ITEM
export const updateItem = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) return fail(res, 400, "Invalid item id");

    const { name, price, categoryId, available } = req.body || {};

    const itemRef = itemsCollection.doc(id);
    const itemSnap = await itemRef.get();

    if (!itemSnap.exists) return fail(res, 404, "Item not found");

    const updateData = { updatedAt: new Date() };

    if (name !== undefined) {
      const cleanedName = cleanName(name);
      if (!cleanedName) return fail(res, 400, "Invalid name (max 100 characters)");
      updateData.name = cleanedName;
    }

    if (price !== undefined) {
      const cleanedPrice = parsePrice(price);
      if (cleanedPrice === null) return fail(res, 400, "Invalid price");
      updateData.price = cleanedPrice;
    }

    if (categoryId !== undefined) {
      if (!(await categoryExists(categoryId))) {
        return fail(res, 400, "Category does not exist");
      }
      updateData.categoryId = categoryId;
    }

    if (available !== undefined) {
      updateData.available = parseBool(available);
    }

    // New image: upload first, then remove the old one
    if (req.file) {
      const oldPath = itemSnap.data().imagePath;
      const image = await uploadImage(req.file);

      updateData.imageUrl = image.imageUrl;
      updateData.imagePath = image.imagePath;

      if (oldPath) {
        bucket.file(oldPath).delete().catch((error) => {
          console.log("Old image could not be deleted:", error.message);
        });
      }
    }

    await itemRef.update(updateData);

    const updatedSnap = await itemRef.get();

    res.json({
      success: true,
      message: "Item updated successfully",
      item: { id: updatedSnap.id, ...updatedSnap.data() },
    });
  } catch (error) {
    console.error("Update item error:", error);
    fail(res, error.status || 500, error.status ? error.message : "Failed to update item");
  }
};

// DELETE ITEM
export const deleteItem = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) return fail(res, 400, "Invalid item id");

    const itemRef = itemsCollection.doc(id);
    const itemSnap = await itemRef.get();

    if (!itemSnap.exists) return fail(res, 404, "Item not found");

    const { imagePath } = itemSnap.data();

    await itemRef.delete();

    // Remove the image in the background; don't make the user wait for it
    if (imagePath) {
      bucket.file(imagePath).delete().catch((error) => {
        console.log("Image deletion failed:", error.message);
      });
    }

    res.json({ success: true, message: "Item deleted successfully" });
  } catch (error) {
    console.error("Delete item error:", error);
    fail(res, 500, "Failed to delete item");
  }
};
