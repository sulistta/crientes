export function normalizeBrazilPhoneToE164(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  if (!digits) {
    return null;
  }

  const withoutInternationalPrefix = digits.startsWith("00") ? digits.slice(2) : digits;
  const countryNormalized = withoutInternationalPrefix.startsWith("55")
    ? withoutInternationalPrefix
    : `55${withoutInternationalPrefix}`;

  const national = countryNormalized.slice(2);
  if (!/^\d{10,11}$/.test(national)) {
    return null;
  }

  const ddd = Number(national.slice(0, 2));
  if (ddd < 11 || ddd > 99) {
    return null;
  }

  return `+${countryNormalized}`;
}

export function e164ToWhatsAppPhone(e164: string): string {
  if (!/^\+\d{10,15}$/.test(e164)) {
    throw new Error(`Invalid E.164 phone: ${e164}`);
  }

  return e164.slice(1);
}
