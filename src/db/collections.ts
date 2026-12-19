import type { Collection, Db, ObjectId } from "mongodb";

export type Role = "admin" | "user" | "seller";
export type SellerStatus = "pending" | "approved" | "rejected" | null;
export type ListingStatus = "pending" | "approved" | "rejected" | "sold" | "active";
export type Condition = "new" | "like-new" | "used" | "refurbished";
export type OrderStatus = "pending" | "confirmed" | "shipped" | "delivered" | "cancelled" | "refunded";
export type PaymentStatus = "unpaid" | "paid" | "failed" | "refunded";
export type PaymentRecordStatus = "pending" | "paid" | "failed" | "refunded";
export type ApplicationStatus = "pending" | "approved" | "rejected";

export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
  phone?: string;
  address?: string;
  role: Role;
  sellerStatus: SellerStatus;
  businessName?: string;
  businessDescription?: string;
  isBanned: boolean;
  wishlist: string[];
  rejectedReason?: string;
}

export interface CategoryDoc {
  _id: ObjectId;
  name: string;
  slug: string;
  description: string;
  image: string;
  isActive: boolean;
  createdAt: Date;
}

export interface ListingDoc {
  _id: ObjectId;
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: string;
  condition: Condition;
  location: string;
  sellerId: string;
  status: ListingStatus;
  rejectionReason?: string;
  isFeatured: boolean;
  views: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  city: string;
  postalCode: string;
}

export interface ListingSnapshot {
  title: string;
  image: string;
  price: number;
  condition: Condition;
}

export interface StatusHistoryEntry {
  status: OrderStatus | PaymentStatus;
  at: Date;
  by: string;
}

export interface OrderDoc {
  _id: ObjectId;
  buyerId: string;
  sellerId: string;
  listingId: string;
  amount: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  shippingAddress: ShippingAddress;
  listingSnapshot: ListingSnapshot;
  statusHistory: StatusHistoryEntry[];
  refundRequest: { reason: string; at: Date; by: string } | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface PaymentDoc {
  _id: ObjectId;
  orderId: string;
  transactionId: string;
  amount: number;
  method: "stripe";
  status: PaymentRecordStatus;
  stripeSessionId: string;
  gatewayResponse: unknown;
  createdAt: Date;
}

export interface ReviewDoc {
  _id: ObjectId;
  orderId: string;
  reviewerId: string;
  sellerId: string;
  listingId: string;
  rating: number;
  comment: string;
  createdAt: Date;
}

export interface SellerApplicationDoc {
  _id: ObjectId;
  userId: string;
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
  status: ApplicationStatus;
  rejectionReason?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
}

export interface NotificationDoc {
  _id: ObjectId;
  userId: string;
  type: string;
  title: string;
  body: string;
  link: string;
  isRead: boolean;
  createdAt: Date;
}

export interface Collections {
  users: Collection<UserDoc>;
  categories: Collection<CategoryDoc>;
  listings: Collection<ListingDoc>;
  orders: Collection<OrderDoc>;
  payments: Collection<PaymentDoc>;
  reviews: Collection<ReviewDoc>;
  sellerApplications: Collection<SellerApplicationDoc>;
  notifications: Collection<NotificationDoc>;
}

export function collections(db: Db): Collections {
  return {
    users: db.collection<UserDoc>("users"),
    categories: db.collection<CategoryDoc>("categories"),
    listings: db.collection<ListingDoc>("listings"),
    orders: db.collection<OrderDoc>("orders"),
    payments: db.collection<PaymentDoc>("payments"),
    reviews: db.collection<ReviewDoc>("reviews"),
    sellerApplications: db.collection<SellerApplicationDoc>("sellerApplications"),
    notifications: db.collection<NotificationDoc>("notifications"),
  };
}
