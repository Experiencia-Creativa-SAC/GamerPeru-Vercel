export function originalFromForm(data: Pick<URLSearchParams, "get">) {
  const value = (key: string) => data.get(key) ?? "";
  const person = (prefix: string) => ({
    name: value(prefix + "Name"),
    documentType: value(prefix + "DocumentType"),
    documentNumber: value(prefix + "DocumentNumber"),
    address: value(prefix + "Address"),
    phone: value(prefix + "Phone"),
    email: value(prefix + "Email"),
  });
  const representative = person("representative");
  return {
    kind: value("kind"),
    minor: value("minor") === "on",
    consumer: person("consumer"),
    representative: representative.name || value("minor") === "on" ? representative : null,
    subjectType: value("subjectType"),
    subject: value("subject"),
    amount: value("amount"),
    detail: value("detail"),
    request: value("request"),
    channel: value("channel"),
    signature: value("signature"),
    sendCopy: value("sendCopy") === "on",
  };
}
