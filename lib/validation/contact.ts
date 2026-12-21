import { z } from "zod";

/** The public contact form (/contact). Shared by the form and POST /api/contact. */
export const contactSchema = z.object({
  name: z.string({ message: "Your name is required" }).trim().min(1, "Your name is required").max(120, "Your name is too long"),
  email: z
    .string({ message: "Your email is required" })
    .trim()
    .toLowerCase()
    .min(1, "Your email is required")
    .pipe(z.email("Enter a valid email address")),
  phone: z.string().trim().max(30, "Phone number is too long").optional().transform((v) => v ?? ""),
  reference: z.string().trim().toUpperCase().max(20, "Booking reference is too long").optional().transform((v) => v ?? ""),
  message: z
    .string({ message: "Type your message" })
    .trim()
    .min(1, "Type your message")
    .max(3000, "Your message is too long. Please keep it under 3000 characters."),
  /** Honeypot: hidden from people, filled in by spam bots. */
  website: z.string().optional(),
});
export type ContactInput = z.input<typeof contactSchema>;
export type ContactMessage = z.output<typeof contactSchema>;
