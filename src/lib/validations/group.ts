import { z } from "zod";
import { SETTLEMENT_ASSETS } from "../constants";

const SUPPORTED_CURRENCIES = SETTLEMENT_ASSETS.map((a) => a.code);

const STELLAR_PUBLIC_KEY_REGEX = /^G[A-Z2-7]{55}$/;

export const groupCreationSchema = z.object({
  name: z
    .string()
    .min(1, "Group name is required")
    .max(50, "Group name cannot exceed 50 characters")
    .refine((val) => !/[<>\/\\]/.test(val), {
      message: "Group name contains invalid special characters",
    }),
  currency: z.string().refine((val) => SUPPORTED_CURRENCIES.includes(val), {
    message: "Please select a valid currency",
  }),
  memberPublicKeys: z
    .array(
      z.object({
        publicKey: z
          .string()
          .min(1, "Public key is required")
          .refine((val) => STELLAR_PUBLIC_KEY_REGEX.test(val), {
            message: "Invalid Stellar public key format (must start with G and be 56 characters)",
          }),
      })
    )
    .optional(),
});

export type GroupCreationValues = z.infer<typeof groupCreationSchema>;
