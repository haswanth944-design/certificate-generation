export type UserRole = 'admin' | 'designer' | 'teacher';

export type TemplateStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'published';

export type CertificateTheme = 'ivory-gold' | 'obsidian-gold' | 'emerald-gold' | 'navy-gold';

export type BorderStyle = 'ornate' | 'ribbon' | 'double-line' | 'minimal';

export type ElementType = 'text' | 'image' | 'signature' | 'qr' | 'seal' | 'crest';

export type FontChoice =
  | 'Playfair Display'
  | 'Great Vibes'
  | 'Plus Jakarta Sans'
  | 'JetBrains Mono';

export interface CertificateElement {
  id: string;
  type: ElementType;
  label: string;
  /** Text content or placeholder like {{student_name}} */
  content: string;
  /** Position & dimensions as percentage of canvas (0–100) for responsive scaling & exact PDF fidelity */
  x: number;
  y: number;
  width: number;
  height: number;
  fontFamily: FontChoice;
  fontSize: number; // Base px at 1120px width (landscape) or 792px width (portrait)
  fontWeight: '400' | '500' | '600' | '700';
  italic: boolean;
  uppercase: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  opacity: number;
  /** Compact compressed dataURL for uploaded logo/image/signature */
  imageUrl?: string;
}

export interface CertificateTemplate {
  id: string;
  title: string;
  description?: string;
  category: string;
  orientation: 'landscape' | 'portrait';
  theme: CertificateTheme;
  backgroundColor: string;
  accentColor: string;
  borderStyle: BorderStyle;
  elements: CertificateElement[];
  status: TemplateStatus;
  rejectionReason?: string;
  creatorId: string;
  creatorName: string;
  reviewerId?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AccountStatus = 'active' | 'pending' | 'rejected' | 'suspended';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  phone?: string;
  photoURL?: string;
  role: UserRole;
  requestedRole?: 'none' | UserRole;
  accountStatus?: AccountStatus;
  emailVerified?: boolean;
  organization?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CertificateRecord {
  certificateId: string;
  studentName: string;
  eventName: string;
  organization: string;
  issueDate: string;
  templateId: string;
  templateTitle: string;
  issuedBy: string;
  issuerName: string;
  batchId: string;
  status: 'valid' | 'revoked';
  createdAt?: unknown;
}

export interface GenerationBatch {
  id: string;
  templateId: string;
  templateTitle: string;
  eventName: string;
  organization: string;
  totalCount: number;
  issuedBy: string;
  issuerName: string;
  sampleNames: string[];
  createdAt?: unknown;
}

export interface ActivityLog {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  target: string;
  createdAt?: unknown;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning';
  read: boolean;
  createdAt?: unknown;
}

export type EmailDeliveryStatus = 'pending' | 'processing' | 'sent' | 'delivered' | 'failed';

export type CampaignStatus = 'draft' | 'processing' | 'completed' | 'partial' | 'failed';

export interface EmailCampaign {
  id: string;
  teacherId: string;
  teacherName: string;
  templateId: string;
  templateTitle: string;
  campaignName: string;
  eventName: string;
  organization: string;
  subject: string;
  body: string;
  totalRecipients: number;
  validRecipients: number;
  invalidRecipients: number;
  duplicateRecipients: number;
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  pendingCount: number;
  status: CampaignStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
  completedAt?: unknown;
}

export interface EmailRecipient {
  id: string;
  campaignId: string;
  teacherId: string;
  recipientName: string;
  recipientEmail: string;
  eventName: string;
  organization: string;
  issueDate: string;
  certificateId: string;
  filename: string;
  status: EmailDeliveryStatus;
  resendMessageId?: string;
  errorMessage?: string;
  sentAt?: unknown;
  deliveredAt?: unknown;
  retryCount: number;
  updatedAt?: unknown;
}

export type AppRoute =
  | { view: 'landing' }
  | { view: 'login' }
  | { view: 'signup' }
  | { view: 'forgot-password' }
  | { view: 'verify-email' }
  | { view: 'pending-approval' }
  | { view: 'dashboard'; tab?: string }
  | { view: 'designer'; templateId?: string }
  | { view: 'verify'; certificateId?: string };

export const DYNAMIC_PLACEHOLDERS = [
  { key: '{{student_name}}', label: 'Student Name', sample: 'Haswanth Kasarla' },
  { key: '{{email}}', label: 'Recipient Email', sample: 'student@institution.edu' },
  { key: '{{event_name}}', label: 'Event Name', sample: 'SustainTech Sprint 2K26' },
  { key: '{{date}}', label: 'Issue Date', sample: '28 Dec 2026' },
  { key: '{{certificate_id}}', label: 'Certificate ID', sample: 'CF-2026-A8K2M9' },
  { key: '{{organization}}', label: 'Organization', sample: 'Innovation for a Sustainable Future' },
] as const;

export const BOOTSTRAPPED_ADMIN_EMAIL = '24761a05cd@lbrce.ac.in';
