import { db } from "../config/firebase.js";
import { priceCart } from "../utils/pricing.js";
import { isValidId } from "../utils/validate.js";

const salesCollection = db.collection("sales");

// CREATE SALE (prices come from Firestore, never from the request)
export const createSale = async (req, res) => {
  try {
    const counterRef = db.collection("settings").doc("billing");
    const saleRef = salesCollection.doc();

    let failure = null;
    let saleData = null;

    await db.runTransaction(async (transaction) => {
      failure = null;

      const priced = await priceCart(transaction, req.body?.items, "id");

      if (priced.error) {
        failure = priced.error;
        return;
      }

      const counterSnap = await transaction.get(counterRef);
      const nextBillNumber =
        (counterSnap.exists ? Number(counterSnap.data().lastBillNumber) || 0 : 0) + 1;

      saleData = {
        billNumber: `BILL-${String(nextBillNumber).padStart(6, "0")}`,
        items: priced.lines,
        total: priced.total,
        itemCount: priced.lines.reduce((sum, item) => sum + item.quantity, 0),
        createdBy: {
          uid: req.user.uid,
          email: req.user.email || null,
        },
        createdAt: new Date(),
      };

      transaction.set(counterRef, { lastBillNumber: nextBillNumber }, { merge: true });
      transaction.set(saleRef, saleData);
    });

    if (failure) {
      return res.status(400).json({ success: false, message: failure });
    }

    res.status(201).json({
      success: true,
      message: "Sale created successfully",
      sale: { id: saleRef.id, ...saleData },
    });
  } catch (error) {
    console.error("Create sale error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create sale",
    });
  }
};

// GET ALL SALES
export const getSales = async (req, res) => {
  try {
    const requested = parseInt(req.query.limit, 10);
    const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 10000) : 5000;

    const snapshot = await salesCollection
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();

    const sales = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    res.json({ success: true, sales });
  } catch (error) {
    console.error("Get sales error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get sales",
    });
  }
};

// GET SINGLE SALE
export const getSale = async (req, res) => {
  try {
    const { id } = req.params;

    if (!isValidId(id)) {
      return res.status(400).json({ success: false, message: "Invalid sale id" });
    }

    const saleSnap = await salesCollection.doc(id).get();

    if (!saleSnap.exists) {
      return res.status(404).json({
        success: false,
        message: "Sale not found",
      });
    }

    res.json({
      success: true,
      sale: { id: saleSnap.id, ...saleSnap.data() },
    });
  } catch (error) {
    console.error("Get sale error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get sale",
    });
  }
};