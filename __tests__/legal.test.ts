import {
  acceptLegal, getLegalConsentInfo, hasAcceptedLegal, LEGAL_CONSENT_AT_KEY, LEGAL_CONSENT_VERSION_KEY, revokeLegalConsent,
} from '../src/features/legal/consent';
import { getLegalDocument, LEGAL_DOCUMENTS, LEGAL_VERSION } from '../src/features/legal/documents';
import { getSetting, setSetting } from '../src/db/repositories/settings';
import { createTestDb } from './helpers/testDb';

describe('法律文档与协议同意', () => {
  it('隐私政策与用户协议包含版本、标题与关键隐私承诺', () => {
    expect(LEGAL_DOCUMENTS.privacy.title).toBe('隐私政策');
    expect(LEGAL_DOCUMENTS.terms.title).toBe('用户协议');
    expect(LEGAL_DOCUMENTS.privacy.version).toBe(LEGAL_VERSION);
    const privacyText = LEGAL_DOCUMENTS.privacy.sections.flatMap((s) => s.paragraphs).join('\n');
    expect(privacyText).toContain('ML Kit');
    expect(privacyText).toContain('不保存截图');
    expect(privacyText).toContain('不保存通知原文');
    expect(privacyText).toContain('INTERNET');
    expect(getLegalDocument('privacy')?.id).toBe('privacy');
    expect(getLegalDocument('terms')?.id).toBe('terms');
    expect(getLegalDocument('unknown')).toBeNull();
    expect(getLegalDocument(null)).toBeNull();
  });

  it('未同意时 accepted 为 false；同意后记录当前版本与时间；撤回后清除', async () => {
    const { db } = await createTestDb();
    expect(hasAcceptedLegal(db)).toBe(false);
    expect(getLegalConsentInfo(db)).toEqual({ accepted: false, version: null, acceptedAt: null });

    acceptLegal(db, '2026-12-26T10:00:00');
    expect(hasAcceptedLegal(db)).toBe(true);
    expect(getSetting(db, LEGAL_CONSENT_VERSION_KEY)).toBe(LEGAL_VERSION);
    expect(getSetting(db, LEGAL_CONSENT_AT_KEY)).toBe('2026-12-26T10:00:00');
    expect(getLegalConsentInfo(db)).toEqual({ accepted: true, version: LEGAL_VERSION, acceptedAt: '2026-12-26T10:00:00' });

    revokeLegalConsent(db);
    expect(hasAcceptedLegal(db)).toBe(false);
    expect(getSetting(db, LEGAL_CONSENT_VERSION_KEY)).toBeNull();
    expect(getSetting(db, LEGAL_CONSENT_AT_KEY)).toBeNull();
  });

  it('旧版本同意记录视为未同意，需要重新同意', async () => {
    const { db } = await createTestDb();
    setSetting(db, LEGAL_CONSENT_VERSION_KEY, '2020-01-01');
    setSetting(db, LEGAL_CONSENT_AT_KEY, '2020-01-01T00:00:00');
    expect(hasAcceptedLegal(db)).toBe(false);
    expect(getLegalConsentInfo(db).accepted).toBe(false);
  });
});
