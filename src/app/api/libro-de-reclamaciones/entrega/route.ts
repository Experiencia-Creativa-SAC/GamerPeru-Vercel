import { z } from "zod";
import { boundedText, privateBookHeaders } from "@/lib/complaints/http";
import { recordComplaintMailEvidence } from "@/lib/complaints/mail";
import { verifyResendDelivery } from "@/lib/complaints/webhook";

const states = {
  "email.delivered": "entregado",
  "email.bounced": "fallido",
  "email.failed": "fallido",
  "email.suppressed": "fallido",
  "email.delivery_delayed": "demorado",
} as const;
const eventSchema = z.object({
  type: z.string(),
  created_at: z.string().datetime({ offset: true }),
  data: z.object({
    email_id: z.string().uuid(),
    tags: z.object({ category: z.literal("complaints_book") }),
  }),
});
export async function POST(request: Request) {
  const headers = privateBookHeaders;
  const secret = process.env.GP_COMPLAINTS_WEBHOOK_SECRET;
  if (!secret) return new Response(null, { status: 503, headers });
  try {
    const body = await boundedText(request);
    if (body === null || !(await verifyResendDelivery(body, request.headers, secret)))
      return new Response(null, { status: 403, headers });
    const event = eventSchema.safeParse(JSON.parse(body));
    if (!event.success || !Object.hasOwn(states, event.data.type))
      return new Response(null, { status: 204, headers });
    await recordComplaintMailEvidence({
      eventId: request.headers.get("svix-id")!,
      providerId: event.data.data.email_id,
      date: event.data.created_at,
      state: states[event.data.type as keyof typeof states],
    });
    return new Response(null, { status: 204, headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
