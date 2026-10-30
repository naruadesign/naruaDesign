import type { BillingSummary } from './billing';
import type { TaskPriority, TaskStatus, TaskType } from './schemas/tasks';
import type { PublicUser, UserRole } from './types';

export interface TaskLink {
  label: string;
  url: string;
}

export interface PublicTaskImage {
  id: string;
  originalName: string;
  width: number;
  height: number;
  /** URLs served by the API (signed-in owner of the task or admins only). */
  thumbUrl: string;
  fullUrl: string;
}

/** A non-image attachment (PDF, document, ZIP, …). Always downloaded, never shown inline. */
export interface PublicTaskFile {
  id: string;
  originalName: string;
  sizeBytes: number;
  /** Served by the API as a download (signed-in owner of the task or admins only). */
  downloadUrl: string;
}

/** One chat message on a task. `author` is who wrote it; `authorName` is what to show. */
export interface TaskMessage {
  id: string;
  body: string;
  author: 'client' | 'team';
  authorName: string;
  createdAt: string;
}

export interface PublicTaskUpdate {
  id: string;
  /** Files and images the team attached to this update. */
  images: PublicTaskImage[];
  files: PublicTaskFile[];
  body: string;
  links: TaskLink[];
  internal: boolean;
  authorName: string;
  createdAt: string;
}

export interface TaskSummary {
  id: string;
  title: string;
  /** The client's one-line summary. */
  description: string;
  status: TaskStatus;
  taskType: TaskType;
  priority: TaskPriority;
  progress: number;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  imageCount: number;
}

export interface TaskDetail extends TaskSummary {
  userId: string;
  description: string;
  contentHtml: string;
  completedAt: string | null;
  createdAt: string;
  images: PublicTaskImage[];
  files: PublicTaskFile[];
  updates: PublicTaskUpdate[];
}

export interface AdminUserRow {
  id: string;
  email: string;
  role: UserRole;
  phoneE164: string;
  emailVerified: boolean;
  disabled: boolean;
  /** 'trial_expired' when deactivated automatically after an unused free trial. */
  disabledReason: string | null;
  plan: BillingSummary['plan'];
  subscriptionStatus: string | null;
  openTasks: number;
  createdAt: string;
}

export interface AdminUserDetail {
  user: PublicUser & { disabled: boolean; disabledReason: string | null; termsVersion: string };
  billing: BillingSummary;
  tasks: TaskSummary[];
  sessionCount: number;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface AdminStats {
  clients: number;
  activeSubscriptions: number;
  paymentProblems: number;
  openTasks: number;
  unreadMessages: number;
}

export interface AdminContactMessage {
  id: string;
  name: string;
  email: string;
  phoneCountry: string;
  phoneE164: string;
  /** Old messages only (the form no longer has a subject). */
  subject: string;
  message: string;
  /** The visitor's country (ISO code), time zone and preferred call time; null on old messages. */
  country: string | null;
  timeZone: string | null;
  preferredAt: string | null;
  emailSent: boolean;
  read: boolean;
  archived: boolean;
  createdAt: string;
}

export interface AuditEntry {
  id: string;
  actorEmail: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface TwoFactorSetup {
  /** otpauth:// link (for manual entry) and the same as a QR code image. */
  otpauthUrl: string;
  qrDataUrl: string;
  secret: string;
}
