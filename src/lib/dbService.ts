import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, makeDocId, OperationType, timestampToDate } from '../firebase.ts';
import type {
  AccountStatus,
  ActivityLog,
  AppNotification,
  CampaignStatus,
  CertificateRecord,
  CertificateTemplate,
  EmailCampaign,
  EmailDeliveryStatus,
  EmailRecipient,
  GenerationBatch,
  TemplateStatus,
  UserProfile,
  UserRole,
} from '../types.ts';
import { sanitizeFileName } from './pdfGenerator.ts';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../types.ts';
import { STARTER_PRESETS } from './templates.ts';

// ---------------------------------------------------------
// Users & Roles
// ---------------------------------------------------------
export interface SignupMeta {
  fullName?: string;
  phone?: string;
  organization?: string;
  requestedRole?: 'teacher' | 'designer';
}

export async function syncUserProfile(
  firebaseUser: {
    uid: string;
    email: string | null;
    displayName: string | null;
    photoURL: string | null;
    emailVerified?: boolean;
  },
  signupMeta?: SignupMeta
): Promise<UserProfile> {
  const email = firebaseUser.email || '';
  const isBootstrap =
    email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
    firebaseUser.emailVerified === true;
  const ref = doc(db, 'users', firebaseUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      const updates: Record<string, unknown> = {};
      if (firebaseUser.displayName && firebaseUser.displayName !== existing.displayName) {
        updates.displayName = firebaseUser.displayName.slice(0, 120);
      }
      if (firebaseUser.photoURL && firebaseUser.photoURL !== existing.photoURL) {
        updates.photoURL = firebaseUser.photoURL.slice(0, 500);
      }
      const effectiveVerified = Boolean(existing.emailVerified || firebaseUser.emailVerified);
      if (effectiveVerified && existing.emailVerified !== true) {
        updates.emailVerified = true;
      }
      if (isBootstrap && (existing.role !== 'admin' || existing.accountStatus !== 'active')) {
        updates.role = 'admin';
        updates.accountStatus = 'active';
        updates.requestedRole = 'none';
      }
      if (Object.keys(updates).length > 0) {
        updates.updatedAt = serverTimestamp();
        await updateDoc(ref, updates);
        return {
          ...existing,
          displayName: (updates.displayName as string) ?? existing.displayName,
          photoURL: (updates.photoURL as string) ?? existing.photoURL,
          role: (updates.role as UserRole) ?? existing.role,
          accountStatus:
            (updates.accountStatus as AccountStatus) ?? existing.accountStatus ?? 'active',
          requestedRole:
            (updates.requestedRole as 'none' | UserRole) ?? existing.requestedRole,
          emailVerified: effectiveVerified,
        };
      }
      return {
        ...existing,
        accountStatus: existing.accountStatus || 'active',
        emailVerified: effectiveVerified,
      };
    }

    // Strict least-privilege: never let client self-assign 'admin' or active 'designer'
    const role: UserRole = isBootstrap ? 'admin' : 'teacher';
    const wantsDesigner = !isBootstrap && signupMeta?.requestedRole === 'designer';
    const accountStatus: AccountStatus = wantsDesigner ? 'pending' : 'active';
    const requestedRole: 'none' | UserRole = wantsDesigner ? 'designer' : 'none';

    const profilePayload = {
      uid: firebaseUser.uid,
      email,
      displayName: (
        signupMeta?.fullName ||
        firebaseUser.displayName ||
        email.split('@')[0] ||
        'CertiForge Member'
      )
        .trim()
        .slice(0, 120),
      phone: (signupMeta?.phone || '').trim().slice(0, 32),
      photoURL: (firebaseUser.photoURL || '').slice(0, 500),
      role,
      requestedRole,
      accountStatus,
      emailVerified: Boolean(firebaseUser.emailVerified),
      organization: (signupMeta?.organization || '').trim().slice(0, 160),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profilePayload);
    return {
      ...profilePayload,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function listAllUsers(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const u = d.data() as UserProfile;
      return { ...u, accountStatus: u.accountStatus || 'active' };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function updateUserRole(uid: string, role: UserRole, actor: UserProfile): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      role,
      requestedRole: 'none',
      accountStatus: 'active',
      updatedAt: serverTimestamp(),
    });
    await logActivity(actor, `Changed user role to ${role}`, uid);
    await pushNotification(uid, 'Role updated', `Your workspace role is now ${role}.`, 'success');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function approveDesignerRequest(uid: string, userName: string, actor: UserProfile): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      role: 'designer',
      requestedRole: 'none',
      accountStatus: 'active',
      updatedAt: serverTimestamp(),
    });
    await logActivity(actor, 'Approved designer access', userName || uid);
    await pushNotification(
      uid,
      'Designer Access Approved',
      'Your account has been approved! You now have full access to the Certificate Designer Studio.',
      'success'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function rejectDesignerRequest(uid: string, userName: string, actor: UserProfile): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      requestedRole: 'none',
      accountStatus: 'rejected',
      updatedAt: serverTimestamp(),
    });
    await logActivity(actor, 'Rejected designer request', userName || uid);
    await pushNotification(
      uid,
      'Designer Request Declined',
      'Your designer access request was not approved. Contact an administrator if you have questions.',
      'warning'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function setUserAccountStatus(
  uid: string,
  status: AccountStatus,
  userName: string,
  actor: UserProfile
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      accountStatus: status,
      updatedAt: serverTimestamp(),
    });
    await logActivity(actor, `Set account status to ${status}`, userName || uid);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function requestRoleUpgrade(uid: string, requestedRole: 'designer' | 'teacher'): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      requestedRole,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function markEmailOtpVerified(uid: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      emailVerified: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

// ---------------------------------------------------------
// Templates & Approval Workflow
// ---------------------------------------------------------
export async function listTemplatesForRole(user: UserProfile): Promise<CertificateTemplate[]> {
  try {
    if (user.role === 'admin') {
      const q = query(collection(db, 'templates'), orderBy('updatedAt', 'desc'), limit(100));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as CertificateTemplate);
    }

    // Fetch published templates + own created templates (strictly matching Firestore rules!)
    const [pubSnap, ownSnap] = await Promise.all([
      getDocs(query(collection(db, 'templates'), where('status', '==', 'published'), limit(50))),
      getDocs(query(collection(db, 'templates'), where('creatorId', '==', user.uid), limit(50))),
    ]);

    const map = new Map<string, CertificateTemplate>();
    pubSnap.docs.forEach((d) => map.set(d.id, d.data() as CertificateTemplate));
    ownSnap.docs.forEach((d) => map.set(d.id, d.data() as CertificateTemplate));
    return Array.from(map.values());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'templates');
  }
}

export async function saveTemplate(
  template: Omit<CertificateTemplate, 'createdAt' | 'updatedAt'>,
  isNew: boolean,
  actor: UserProfile
): Promise<CertificateTemplate> {
  const ref = doc(db, 'templates', template.id);
  try {
    if (isNew) {
      const payload = {
        id: template.id,
        title: template.title.trim().slice(0, 120),
        description: (template.description || '').trim().slice(0, 400),
        category: template.category.trim().slice(0, 60) || 'General',
        orientation: template.orientation,
        theme: template.theme,
        backgroundColor: template.backgroundColor.slice(0, 20),
        accentColor: template.accentColor.slice(0, 20),
        borderStyle: template.borderStyle,
        elements: template.elements.slice(0, 60),
        status: template.status,
        rejectionReason: '',
        creatorId: actor.uid,
        creatorName: actor.displayName.slice(0, 120),
        reviewerId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      await logActivity(
        actor,
        payload.status === 'pending' ? 'Submitted new template' : payload.status === 'published' ? 'Published template' : 'Created template draft',
        payload.title
      );
      return { ...payload, createdAt: new Date(), updatedAt: new Date() };
    }

    const updatePayload: Record<string, unknown> = {
      title: template.title.trim().slice(0, 120),
      description: (template.description || '').trim().slice(0, 400),
      category: template.category.trim().slice(0, 60) || 'General',
      orientation: template.orientation,
      theme: template.theme,
      backgroundColor: template.backgroundColor.slice(0, 20),
      accentColor: template.accentColor.slice(0, 20),
      borderStyle: template.borderStyle,
      elements: template.elements.slice(0, 60),
      status: template.status,
      rejectionReason: template.rejectionReason || '',
      updatedAt: serverTimestamp(),
    };
    if (actor.role === 'admin' && template.reviewerId !== undefined) {
      updatePayload.reviewerId = template.reviewerId;
    }
    await updateDoc(ref, updatePayload);
    await logActivity(
      actor,
      template.status === 'pending' ? 'Submitted template for approval' : 'Updated template',
      template.title
    );
    return { ...template, updatedAt: new Date() };
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `templates/${template.id}`);
  }
}

export async function transitionTemplateStatus(
  template: CertificateTemplate,
  nextStatus: TemplateStatus,
  actor: UserProfile,
  rejectionReason = ''
): Promise<void> {
  const ref = doc(db, 'templates', template.id);
  try {
    const updates: Record<string, unknown> = {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    };
    if (actor.role === 'admin') {
      updates.reviewerId = actor.uid;
      updates.rejectionReason = nextStatus === 'rejected' ? rejectionReason.slice(0, 300) : '';
    }
    await updateDoc(ref, updates);

    const actionLabels: Record<TemplateStatus, string> = {
      draft: 'Moved template to draft',
      pending: 'Submitted template for review',
      approved: 'Approved template',
      rejected: 'Rejected template',
      published: 'Published template',
    };
    await logActivity(actor, actionLabels[nextStatus], template.title);

    if (template.creatorId && template.creatorId !== actor.uid) {
      const msg =
        nextStatus === 'rejected' && rejectionReason
          ? `"${template.title}" needs revisions: ${rejectionReason}`
          : `"${template.title}" status updated to ${nextStatus}.`;
      await pushNotification(
        template.creatorId,
        `Template ${nextStatus}`,
        msg,
        nextStatus === 'rejected' ? 'warning' : 'success'
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `templates/${template.id}`);
  }
}

export async function deleteTemplate(template: CertificateTemplate, actor: UserProfile): Promise<void> {
  try {
    await deleteDoc(doc(db, 'templates', template.id));
    await logActivity(actor, 'Deleted template', template.title);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `templates/${template.id}`);
  }
}

export async function seedStarterTemplates(actor: UserProfile): Promise<number> {
  let count = 0;
  for (let i = 0; i < STARTER_PRESETS.length; i++) {
    const preset = STARTER_PRESETS[i];
    const id = `tpl-starter-${preset.presetKey}`;
    const ref = doc(db, 'templates', id);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) continue;
      await setDoc(ref, {
        id,
        title: preset.title,
        description: preset.description || '',
        category: preset.category,
        orientation: preset.orientation,
        theme: preset.theme,
        backgroundColor: preset.backgroundColor,
        accentColor: preset.accentColor,
        borderStyle: preset.borderStyle,
        elements: preset.elements,
        status: actor.role === 'admin' ? 'published' : 'draft',
        rejectionReason: '',
        creatorId: actor.uid,
        creatorName: actor.displayName.slice(0, 120),
        reviewerId: actor.role === 'admin' ? actor.uid : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count++;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `templates/${id}`);
    }
  }
  if (count > 0) {
    await logActivity(actor, 'Loaded starter templates', `${count} designs`);
  }
  return count;
}

// ---------------------------------------------------------
// Bulk Certificate Issuance & Public QR Verification
// ---------------------------------------------------------
export async function issueCertificateBatch(params: {
  template: CertificateTemplate;
  rows: Array<Record<string, string>>;
  eventName: string;
  organization: string;
  actor: UserProfile;
}): Promise<{ batchId: string; count: number }> {
  const { template, rows, eventName, organization, actor } = params;
  const batchId = makeDocId('BAT');
  const CHUNK = 400; // Stay safely under Firestore's 500-write batch limit

  try {
    // 1. Write generation batch record
    const batchDocRef = doc(db, 'generationBatches', batchId);
    await setDoc(batchDocRef, {
      id: batchId,
      templateId: template.id,
      templateTitle: template.title.slice(0, 120),
      eventName: eventName.slice(0, 200) || template.title.slice(0, 200),
      organization: organization.slice(0, 160) || 'CertiForge Organization',
      totalCount: rows.length,
      issuedBy: actor.uid,
      issuerName: actor.displayName.slice(0, 120),
      sampleNames: rows.slice(0, 10).map((r) => (r.student_name || 'Recipient').slice(0, 80)),
      createdAt: serverTimestamp(),
    });

    // 2. Write every verifiable certificate record (Zero private email PII!)
    for (let i = 0; i < rows.length; i += CHUNK) {
      const wb = writeBatch(db);
      const slice = rows.slice(i, i + CHUNK);
      for (const r of slice) {
        const certId = (r.certificate_id || '').replace(/[^a-zA-Z0-9_-]/g, '');
        if (!certId) continue;
        const cRef = doc(db, 'certificates', certId);
        wb.set(cRef, {
          certificateId: certId.slice(0, 64),
          studentName: (r.student_name || 'Recipient').slice(0, 160),
          eventName: (r.event_name || eventName || template.title).slice(0, 200),
          organization: (r.organization || organization || 'CertiForge Organization').slice(0, 160),
          issueDate: (r.date || new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })).slice(0, 64),
          templateId: template.id,
          templateTitle: template.title.slice(0, 120),
          issuedBy: actor.uid,
          issuerName: actor.displayName.slice(0, 120),
          batchId,
          status: 'valid',
          createdAt: serverTimestamp(),
        });
      }
      await wb.commit();
    }

    await logActivity(actor, `Issued ${rows.length} certificates`, eventName || template.title);
    await pushNotification(
      actor.uid,
      'Batch complete',
      `${rows.length} verifiable certificates generated for "${eventName || template.title}".`,
      'success'
    );
    return { batchId, count: rows.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'certificates');
  }
}

export async function verifyCertificatePublic(certId: string): Promise<CertificateRecord | null> {
  const clean = certId.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean) return null;
  try {
    const snap = await getDoc(doc(db, 'certificates', clean));
    return snap.exists() ? (snap.data() as CertificateRecord) : null;
  } catch (err) {
    console.warn('Verification lookup error:', err);
    return null;
  }
}

export async function listCertificatesForRole(user: UserProfile): Promise<CertificateRecord[]> {
  try {
    const q =
      user.role === 'admin'
        ? query(collection(db, 'certificates'), orderBy('createdAt', 'desc'), limit(200))
        : query(collection(db, 'certificates'), where('issuedBy', '==', user.uid), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CertificateRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'certificates');
  }
}

export async function setCertificateStatus(
  certId: string,
  status: 'valid' | 'revoked',
  actor: UserProfile
): Promise<void> {
  try {
    await updateDoc(doc(db, 'certificates', certId), { status });
    await logActivity(actor, status === 'revoked' ? 'Revoked certificate' : 'Restored certificate', certId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `certificates/${certId}`);
  }
}

export async function listBatchesForRole(user: UserProfile): Promise<GenerationBatch[]> {
  try {
    const q =
      user.role === 'admin'
        ? query(collection(db, 'generationBatches'), orderBy('createdAt', 'desc'), limit(50))
        : query(collection(db, 'generationBatches'), where('issuedBy', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as GenerationBatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'generationBatches');
  }
}

// ---------------------------------------------------------
// Activity Timeline & Notifications
// ---------------------------------------------------------
export async function logActivity(actor: UserProfile, action: string, target: string): Promise<void> {
  const id = makeDocId('ACT');
  try {
    await setDoc(doc(db, 'activityLogs', id), {
      id,
      actorId: actor.uid,
      actorName: actor.displayName.slice(0, 120),
      actorRole: actor.role,
      action: action.slice(0, 120),
      target: target.slice(0, 200),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Activity log skipped:', err);
  }
}

export async function listActivityLogs(): Promise<ActivityLog[]> {
  try {
    const q = query(collection(db, 'activityLogs'), orderBy('createdAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ActivityLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'activityLogs');
  }
}

export async function pushNotification(
  recipientId: string,
  title: string,
  message: string,
  type: 'info' | 'success' | 'warning' = 'info'
): Promise<void> {
  const id = makeDocId('NTF');
  try {
    await setDoc(doc(db, 'notifications', id), {
      id,
      recipientId,
      title: title.slice(0, 120),
      message: message.slice(0, 300),
      type,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification skipped:', err);
  }
}

export async function listNotifications(uid: string): Promise<AppNotification[]> {
  try {
    const q = query(collection(db, 'notifications'), where('recipientId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AppNotification);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

export async function markNotificationRead(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', id), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
  }
}

// ---------------------------------------------------------
// Automated Certificate Email Distribution Campaigns
// ---------------------------------------------------------
export interface VerifiedWebhookEventDTO {
  resendMessageId: string;
  campaignId: string;
  recipientId: string;
  teacherId: string;
  type:
    | 'email.sent'
    | 'email.delivered'
    | 'email.delivery_delayed'
    | 'email.bounced'
    | 'email.complained';
  occurredAt: string;
  detail?: string;
}

export async function createEmailCampaign(params: {
  template: CertificateTemplate;
  rows: Array<Record<string, string>>;
  campaignName: string;
  eventName: string;
  organization: string;
  subject: string;
  body: string;
  totalCsvRows: number;
  invalidRecipients: number;
  duplicateRecipients: number;
  actor: UserProfile;
}): Promise<{ campaign: EmailCampaign; recipients: EmailRecipient[] }> {
  const {
    template,
    rows,
    campaignName,
    eventName,
    organization,
    subject,
    body,
    totalCsvRows,
    invalidRecipients,
    duplicateRecipients,
    actor,
  } = params;

  const campaignId = makeDocId('CMP');
  const CHUNK = 400;

  try {
    const campaignPayload = {
      id: campaignId,
      teacherId: actor.uid,
      teacherName: actor.displayName.slice(0, 120),
      templateId: template.id,
      templateTitle: template.title.slice(0, 120),
      campaignName: (campaignName.trim() || eventName.trim() || template.title).slice(0, 200),
      eventName: (eventName.trim() || template.title).slice(0, 200),
      organization: (organization.trim() || 'CertiForge Organization').slice(0, 160),
      subject: subject.trim().slice(0, 220),
      body: body.trim().slice(0, 4000),
      totalRecipients: totalCsvRows,
      validRecipients: rows.length,
      invalidRecipients: Math.max(0, invalidRecipients),
      duplicateRecipients: Math.max(0, duplicateRecipients),
      sentCount: 0,
      deliveredCount: 0,
      failedCount: 0,
      pendingCount: rows.length,
      status: 'draft' as CampaignStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'emailCampaigns', campaignId), campaignPayload);

    const recipients: EmailRecipient[] = rows.map((r, idx) => {
      const recipientId = makeDocId(`RCP${idx}`);
      const studentName = (r.student_name || 'Recipient').trim().slice(0, 160);
      const rowEvent = (r.event_name || eventName || template.title).trim().slice(0, 200);
      const filename = `${sanitizeFileName(studentName)}_Certificate_${sanitizeFileName(rowEvent)}.pdf`.slice(0, 180);
      return {
        id: recipientId,
        campaignId,
        teacherId: actor.uid,
        recipientName: studentName,
        recipientEmail: (r.email || '').trim().toLowerCase().slice(0, 200),
        eventName: rowEvent,
        organization: (r.organization || organization || 'CertiForge Organization').trim().slice(0, 160),
        issueDate: (r.date || new Date().toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })).trim().slice(0, 64),
        certificateId: (r.certificate_id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
        filename,
        status: 'pending' as EmailDeliveryStatus,
        resendMessageId: '',
        errorMessage: '',
        retryCount: 0,
      };
    });

    for (let i = 0; i < recipients.length; i += CHUNK) {
      const wb = writeBatch(db);
      for (const rec of recipients.slice(i, i + CHUNK)) {
        const ref = doc(db, 'emailCampaigns', campaignId, 'recipients', rec.id);
        wb.set(ref, {
          ...rec,
          updatedAt: serverTimestamp(),
        });
      }
      await wb.commit();
    }

    await logActivity(actor, `Created email campaign (${rows.length} recipients)`, campaignPayload.campaignName);

    return {
      campaign: {
        ...campaignPayload,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      recipients,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `emailCampaigns/${campaignId}`);
  }
}

export async function listEmailCampaignsForRole(user: UserProfile): Promise<EmailCampaign[]> {
  try {
    const q =
      user.role === 'admin'
        ? query(collection(db, 'emailCampaigns'), limit(50))
        : query(collection(db, 'emailCampaigns'), where('teacherId', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => d.data() as EmailCampaign);
    items.sort((a, b) => {
      const ta = timestampToDate(a.createdAt)?.getTime() || 0;
      const tb = timestampToDate(b.createdAt)?.getTime() || 0;
      return tb - ta;
    });
    return items;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'emailCampaigns');
  }
}

export async function listCampaignRecipients(
  campaignId: string,
  user: UserProfile
): Promise<EmailRecipient[]> {
  try {
    const colRef = collection(db, 'emailCampaigns', campaignId, 'recipients');
    const q =
      user.role === 'admin'
        ? query(colRef, limit(500))
        : query(colRef, where('teacherId', '==', user.uid), limit(500));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as EmailRecipient);
    list.sort((a, b) => a.recipientName.localeCompare(b.recipientName));
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `emailCampaigns/${campaignId}/recipients`);
  }
}

export async function updateCampaignRecipient(
  campaignId: string,
  recipientId: string,
  updates: Partial<
    Pick<
      EmailRecipient,
      'status' | 'resendMessageId' | 'errorMessage' | 'sentAt' | 'deliveredAt' | 'retryCount'
    >
  >
): Promise<void> {
  try {
    const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.status !== undefined) clean.status = updates.status;
    if (updates.resendMessageId !== undefined) clean.resendMessageId = updates.resendMessageId.slice(0, 128);
    if (updates.errorMessage !== undefined) clean.errorMessage = updates.errorMessage.slice(0, 400);
    if (updates.sentAt !== undefined) clean.sentAt = updates.sentAt;
    if (updates.deliveredAt !== undefined) clean.deliveredAt = updates.deliveredAt;
    if (updates.retryCount !== undefined) clean.retryCount = Math.min(20, Math.max(0, updates.retryCount));

    await updateDoc(doc(db, 'emailCampaigns', campaignId, 'recipients', recipientId), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `emailCampaigns/${campaignId}/recipients/${recipientId}`);
  }
}

export async function recalcCampaignCounts(
  campaignId: string,
  recipients: EmailRecipient[],
  statusOverride?: CampaignStatus
): Promise<{
  sentCount: number;
  deliveredCount: number;
  failedCount: number;
  pendingCount: number;
  status: CampaignStatus;
}> {
  let sentCount = 0;
  let deliveredCount = 0;
  let failedCount = 0;
  let pendingCount = 0;
  let processingCount = 0;

  for (const r of recipients) {
    if (r.status === 'delivered') deliveredCount++;
    else if (r.status === 'sent') sentCount++;
    else if (r.status === 'failed') failedCount++;
    else if (r.status === 'processing') processingCount++;
    else pendingCount++;
  }

  let status: CampaignStatus = statusOverride || 'draft';
  if (!statusOverride) {
    if (processingCount > 0) status = 'processing';
    else if (pendingCount === recipients.length) status = 'draft';
    else if (pendingCount === 0 && failedCount === 0) status = 'completed';
    else if (failedCount === recipients.length) status = 'failed';
    else status = 'partial';
  }

  const updatePayload: Record<string, unknown> = {
    sentCount,
    deliveredCount,
    failedCount,
    pendingCount,
    status,
    updatedAt: serverTimestamp(),
  };
  if (status === 'completed') {
    updatePayload.completedAt = serverTimestamp();
  }

  try {
    await updateDoc(doc(db, 'emailCampaigns', campaignId), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `emailCampaigns/${campaignId}`);
  }

  return { sentCount, deliveredCount, failedCount, pendingCount, status };
}

export async function applyWebhookEventsToCampaign(
  campaignId: string,
  events: VerifiedWebhookEventDTO[],
  existingRecipients: EmailRecipient[]
): Promise<{ updatedCount: number; recipients: EmailRecipient[] }> {
  if (events.length === 0) {
    return { updatedCount: 0, recipients: existingRecipients };
  }

  const byId = new Map(existingRecipients.map((r) => [r.id, { ...r }]));
  const byMsg = new Map(
    existingRecipients.filter((r) => r.resendMessageId).map((r) => [r.resendMessageId!, r.id])
  );

  const dirtyIds = new Set<string>();

  for (const ev of events) {
    const recId = byId.has(ev.recipientId) ? ev.recipientId : byMsg.get(ev.resendMessageId);
    if (!recId) continue;
    const rec = byId.get(recId);
    if (!rec) continue;

    if (ev.type === 'email.delivered' && rec.status !== 'delivered') {
      rec.status = 'delivered';
      rec.deliveredAt = ev.occurredAt;
      rec.errorMessage = '';
      dirtyIds.add(recId);
    } else if ((ev.type === 'email.bounced' || ev.type === 'email.complained') && rec.status !== 'failed') {
      rec.status = 'failed';
      rec.errorMessage = (ev.detail || (ev.type === 'email.bounced' ? 'Email bounced by recipient server.' : 'Marked as spam/complaint.')).slice(0, 400);
      dirtyIds.add(recId);
    } else if (ev.type === 'email.delivery_delayed' && rec.status === 'sent') {
      const note = 'Delivery delayed by recipient mail server.';
      if (rec.errorMessage !== note) {
        rec.errorMessage = note;
        dirtyIds.add(recId);
      }
    } else if (ev.type === 'email.sent' && rec.status === 'pending') {
      rec.status = 'sent';
      rec.sentAt = ev.occurredAt;
      dirtyIds.add(recId);
    }
  }

  if (dirtyIds.size === 0) {
    return { updatedCount: 0, recipients: existingRecipients };
  }

  const nextRecipients = existingRecipients.map((r) => byId.get(r.id) || r);
  const dirtyList = Array.from(dirtyIds).map((id) => byId.get(id)!).filter(Boolean);

  for (const rec of dirtyList) {
    await updateCampaignRecipient(campaignId, rec.id, {
      status: rec.status,
      deliveredAt: rec.deliveredAt,
      sentAt: rec.sentAt,
      errorMessage: rec.errorMessage,
    });
  }
  await recalcCampaignCounts(campaignId, nextRecipients);

  return { updatedCount: dirtyIds.size, recipients: nextRecipients };
}

