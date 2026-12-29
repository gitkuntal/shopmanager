export const attributeSqlTypes = {
  text: "VARCHAR(500)",
  number: "DECIMAL(15,4)",
  date: "DATE",
  boolean: "TINYINT(1)",
};

export function fieldKeyFromLabel(label) {
  return String(label)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

export function normalizePinCode(value) {
  const pinCode = String(value ?? "").trim();
  if (pinCode && !/^[0-9]{6}$/.test(pinCode)) {
    throw new Error("PIN code must contain exactly 6 digits.");
  }
  return pinCode;
}

export function validateAttributeValue(definition, value) {
  if (value === undefined || value === null || value === "") {
    if (definition.required) throw new Error(`${definition.label} is required.`);
    return null;
  }

  switch (definition.data_type) {
    case "text": {
      if (typeof value !== "string" || value.length > 500) {
        throw new Error(`${definition.label} must be text of 500 characters or fewer.`);
      }
      return value;
    }
    case "number": {
      const number = Number(value);
      if (!Number.isFinite(number)) throw new Error(`${definition.label} must be a number.`);
      return number;
    }
    case "date": {
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new Error(`${definition.label} must be a valid date.`);
      }
      const parsed = new Date(`${value}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        throw new Error(`${definition.label} must be a valid date.`);
      }
      return value;
    }
    case "boolean":
      if (value === true || value === 1 || value === "1" || value === "true") return 1;
      if (value === false || value === 0 || value === "0" || value === "false") return 0;
      throw new Error(`${definition.label} must be true or false.`);
    default:
      throw new Error(`Unsupported data type for ${definition.label}.`);
  }
}

export function calculateInvoiceLine(item) {
  const weight = Number(item.weight);
  const rate = Number(item.rate);
  const makingPct = Number(item.makingPct);
  const otherPct = Number(item.otherPct);
  const cgstPct = Number(item.cgst);
  const sgstPct = Number(item.sgst);
  if (
    !Number.isFinite(weight) || weight <= 0 ||
    !Number.isFinite(rate) || rate <= 0 ||
    [makingPct, otherPct, cgstPct, sgstPct].some((value) => !Number.isFinite(value) || value < 0)
  ) {
    throw new Error("Invoice items require positive weight and rate and non-negative charges and tax rates.");
  }
  const metalValue = roundMoney(weight * rate);
  const making = roundMoney(metalValue * makingPct / 100);
  const other = roundMoney(metalValue * otherPct / 100);
  const taxable = roundMoney(metalValue + making + other);
  const cgstAmount = roundMoney(taxable * cgstPct / 100);
  const sgstAmount = roundMoney(taxable * sgstPct / 100);
  return {
    metalValue,
    making,
    other,
    taxable,
    cgstAmount,
    sgstAmount,
    total: roundMoney(taxable + cgstAmount + sgstAmount),
  };
}

export function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}
