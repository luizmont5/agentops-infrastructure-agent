import { z } from "zod";

export const deviceIdSchema = z.object({
  device_id: z.string().min(1),
});

export const interfaceMetricsInputSchema = z.object({
  device_id: z.string().min(1),
  interface_name: z.string().min(1),
});

export const activeAlertsInputSchema = z.object({
  device_id: z.string().min(1).optional(),
});

export const emptyInputSchema = z.object({});
