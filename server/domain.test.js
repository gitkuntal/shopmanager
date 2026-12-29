import test from "node:test";
import assert from "node:assert/strict";
import { calculateInvoiceLine, fieldKeyFromLabel, normalizePinCode, validateAttributeValue } from "./domain.js";

test("calculates invoice line charges and split GST", () => {
  const result = calculateInvoiceLine({
    weight: 10,
    rate: 1000,
    makingPct: 10,
    otherPct: 2,
    cgst: 1.5,
    sgst: 1.5,
  });
  assert.deepEqual(result, {
    metalValue: 10000,
    making: 1000,
    other: 200,
    taxable: 11200,
    cgstAmount: 168,
    sgstAmount: 168,
    total: 11536,
  });
});

test("rejects non-positive invoice weight and rate", () => {
  assert.throws(() => calculateInvoiceLine({
    weight: 0, rate: 100, makingPct: 0, otherPct: 0, cgst: 0, sgst: 0,
  }), /positive weight and rate/);
});

test("normalizes custom attribute names to stable field keys", () => {
  assert.equal(fieldKeyFromLabel("Customer Loyalty Tier"), "customer_loyalty_tier");
});

test("normalizes optional six-digit PIN codes without losing leading zeroes", () => {
  assert.equal(normalizePinCode(" 012345 "), "012345");
  assert.equal(normalizePinCode(""), "");
  assert.throws(() => normalizePinCode("12345"), /exactly 6 digits/);
  assert.throws(() => normalizePinCode("12A456"), /exactly 6 digits/);
});

test("validates typed custom attribute values", () => {
  assert.equal(validateAttributeValue({ label: "Loyalty points", data_type: "number" }, "12.5"), 12.5);
  assert.equal(validateAttributeValue({ label: "VIP", data_type: "boolean" }, false), 0);
  assert.throws(() => validateAttributeValue({ label: "Birth date", data_type: "date" }, "2025-02-30"), /valid date/);
  assert.throws(() => validateAttributeValue({ label: "Required field", data_type: "text", required: true }, ""), /required/);
});
