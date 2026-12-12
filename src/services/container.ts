import { prisma } from "@/lib/prisma";
import { createOrderService } from "./order.service";
import { createRetryService } from "./retry.service";

/** Composition root for the web app: services wired to the shared Prisma client. */
export const orderService = createOrderService(prisma);
export const retryService = createRetryService(prisma);
