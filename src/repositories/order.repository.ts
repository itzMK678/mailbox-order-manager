import type { OrderStatus, Prisma, Provider } from "@prisma/client";
import type { Db } from "@/lib/prisma";

const customerSelect = { id: true, name: true, email: true } as const;

export interface Page {
  page: number;
  pageSize: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function paginate<T>(items: T[], total: number, { page, pageSize }: Page): Paginated<T> {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export interface CreateOrderData {
  customerId: string;
  domain: string;
  provider: Provider;
  mailboxCount: number;
  idempotencyKey: string;
  requestHash: string;
}

export interface AdminOrderFilter extends Page {
  status?: OrderStatus | undefined;
  provider?: Provider | undefined;
  q?: string | undefined;
}

export const orderRepository = {
  create(db: Db, data: CreateOrderData) {
    return db.order.create({ data: { ...data, status: "PENDING" } });
  },

  findByIdempotencyKey(db: Db, customerId: string, idempotencyKey: string) {
    return db.order.findUnique({ where: { customerId_idempotencyKey: { customerId, idempotencyKey } } });
  },

  /** Detail view including mailboxes and customer. Scope by customerId for customers. */
  findDetail(db: Db, id: string, customerId?: string) {
    return db.order.findFirst({
      where: { id, ...(customerId ? { customerId } : {}) },
      include: {
        customer: { select: customerSelect },
        mailboxes: { orderBy: { mailboxNumber: "asc" } },
      },
    });
  },

  async listForCustomer(db: Db, customerId: string, filter: Page & { status?: OrderStatus | undefined }) {
    const where: Prisma.OrderWhereInput = { customerId, ...(filter.status ? { status: filter.status } : {}) };
    const [items, total] = await Promise.all([
      db.order.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
      }),
      db.order.count({ where }),
    ]);
    return paginate(items, total, filter);
  },

  async listForAdmin(db: Db, filter: AdminOrderFilter) {
    const where: Prisma.OrderWhereInput = {
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.provider ? { provider: filter.provider } : {}),
      ...(filter.q
        ? {
            OR: [
              { domain: { contains: filter.q, mode: "insensitive" } },
              { customer: { name: { contains: filter.q, mode: "insensitive" } } },
              { customer: { email: { contains: filter.q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      db.order.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (filter.page - 1) * filter.pageSize,
        take: filter.pageSize,
        include: { customer: { select: customerSelect } },
      }),
      db.order.count({ where }),
    ]);
    return paginate(items, total, filter);
  },

  /** Status counts, optionally scoped to one customer. Single grouped query. */
  async statusCounts(db: Db, customerId?: string) {
    const rows = await db.order.groupBy({
      by: ["status"],
      where: customerId ? { customerId } : {},
      _count: { _all: true },
    });
    const counts: Record<OrderStatus, number> = { PENDING: 0, PROVISIONING: 0, ACTIVE: 0, FAILED: 0 };
    for (const r of rows) counts[r.status] = r._count._all;
    return { ...counts, total: counts.PENDING + counts.PROVISIONING + counts.ACTIVE + counts.FAILED };
  },
};
