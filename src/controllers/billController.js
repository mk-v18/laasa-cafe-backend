import { db } from "../config/firebase.js";
import { priceCart } from "../utils/pricing.js";

const billsCollection = db.collection("bills");
const countersCollection = db.collection("counters");

// CREATE BILL
// Prices are looked up server-side and the bill number + bill document are
// written in ONE transaction (one round trip, and no skipped/duplicate numbers).
export const createBill = async (req, res) => {
  const startedAt = Date.now();

  try {
    const counterRef = countersCollection.doc("bills");
    const billRef = billsCollection.doc();

    let failure = null;
    let billData = null;

    await db.runTransaction(async (transaction) => {
      failure = null;

      // Item prices and the bill counter are read AT THE SAME TIME
      // (one network round trip instead of two in a row).
      const [priced, counterSnap] = await Promise.all([
        priceCart(transaction, req.body?.items),
        transaction.get(counterRef),
      ]);

      if (priced.error) {
        failure = priced.error;
        return;
      }

      const nextNumber =
        (counterSnap.exists ? Number(counterSnap.data().lastNumber) || 0 : 0) + 1;

      billData = {
        billNumber: `BILL-${String(nextNumber).padStart(6, "0")}`,
        items: priced.lines,
        total: priced.total,
        createdBy: {
          uid: req.user.uid,
          email: req.user.email || null,
        },
        createdAt: new Date(),
      };

      transaction.set(counterRef, { lastNumber: nextNumber, updatedAt: new Date() }, { merge: true });
      transaction.set(billRef, billData);
    });

    if (failure) {
      return res.status(400).json({ success: false, message: failure });
    }

    // Visible in the browser's Network tab (Timing) to see server speed
    res.set("Server-Timing", `bill;dur=${Date.now() - startedAt}`);

    res.status(201).json({
      success: true,
      message: "Bill created successfully",
      bill: { id: billRef.id, ...billData },
    });
  } catch (error) {
    console.error("Create bill error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create bill",
    });
  }
};

// GET BILLS (newest first, capped so a huge history can't exhaust memory)
export const getBills = async (req, res) => {
  try {
    const requested = parseInt(req.query.limit, 10);
    const limit = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 10000) : 5000;

    const snapshot = await billsCollection
      .orderBy("createdAt", "desc")
      .limit(limit)
      .get();

    const bills = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data(),
    }));

    res.json({ success: true, bills });
  } catch (error) {
    console.error("Get bills error:", error);

    res.status(500).json({
      success: false,
      message: "Failed to get bills",
    });
  }
};