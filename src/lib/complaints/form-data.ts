export function originalFromForm(data: Pick<URLSearchParams, "get">, online = false) {
  const value = (key: string) => data.get(key) ?? "";
  const person = (prefix: string) => ({
    name: value(prefix + "Name"),
    documentType: value(prefix + "DocumentType"),
    documentNumber: value(prefix + "DocumentNumber"),
    address: value(prefix + "Address"),
    phone: value(prefix + "Phone"),
    email: value(prefix + "Email"),
  });
  const consumer = person("consumer");
  const delegate = person("representative");
  const representative = delegate.name || value("minor") === "on" ? delegate : null;
  return {
    kind: value("kind"),
    minor: value("minor") === "on",
    consumer,
    representative,
    subjectType: value("subjectType"),
    subject: value("subject"),
    amount: value("amount"),
    detail: value("detail"),
    request: value("request"),
    channel: value("channel"),
    signature: value("signature"),
    sendCopy: online
      ? Boolean((representative ?? consumer).email.trim())
      : value("sendCopy") === "on",
  };
}
