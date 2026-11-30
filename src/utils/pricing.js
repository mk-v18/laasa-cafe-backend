import { db } from "../config/firebase.js";
import { isValidId, parseQuantity } from "./validate.js";

const MAX_LINES = 100;

// Builds trusted bill lines from a client cart.
// The client only supplies WHICH items and HOW MANY; names and prices are
// always read from Firestore, so a tampered request can't change a price.
// Must be called with a Firestore transaction (reads must come before writes).
export const priceCart = async (transaction, cartItems, idKey = "itemId") => {
  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    return { error: "Bill must contain at least one item" };
  }

  if (cartItems.length > MAX_LINES) {
    return { error: "Too many items in one bill" };
  }

  // Merge duplicate lines for the same item
  const quantities = new Map();

  for (const line of cartItems) {
    const id = line?.[idKey] ?? line?.id ?? line?.itemId;
    const quantity = parseQuantity(line?.quantity);

    if (!isValidId(id) || quantity === null) {
      return { error: "Invalid item or quantity" };
    }

    quantities.set(id, (quantities.get(id) || 0) + quantity);
  }

  const refs = [...quantities.keys()].map((id) => db.collection("items").doc(id));
  const snaps = await transaction.getAll(...refs);

  const lines = [];

  for (const snap of snaps) {
    if (!snap.exists) {
      return { error: "An item in the cart no longer exists" };
    }

    const data = snap.data();

    if (data.available === false) {
      return { error: `${data.name} is currently unavailable` };
    }

    const quantity = quantities.get(snap.id);

    if (quantity > 99) {
      return { error: "Quantity too large" };
    }

    const price = Number(data.price);

    lines.push({
      itemId: snap.id,
      name: String(data.name),
      price,
      quantity,
      total: Math.round(price * quantity * 100) / 100,
    });
  }

  const total = Math.round(lines.reduce((sum, l) => sum + l.total, 0) * 100) / 100;

  return { lines, total };
};