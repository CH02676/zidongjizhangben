export const LEGAL_VERSION = '2026-12-26';

export type LegalDocId = 'privacy' | 'terms';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export interface LegalDocument {
  id: LegalDocId;
  title: string;
  version: string;
  summary: string;
  sections: LegalSection[];
}

export function isLegalDocId(value: unknown): value is LegalDocId {
  return value === 'privacy' || value === 'terms';
}

export const LEGAL_DOCUMENTS: Record<LegalDocId, LegalDocument> = {
  privacy: {
    id: 'privacy',
    title: '隐私政策',
    version: LEGAL_VERSION,
    summary: '本地优先：数据只保存在本机，不联网、不保存通知/界面原文与截图。',
    sections: [
      {
        heading: '一、我们如何处理你的数据',
        paragraphs: [
          '记账本是一款本地优先的 Android 记账应用。你的账户、分类、流水、预算、周期账单、自动记账规则、待确认记录和设置都只保存在你自己手机上的本地数据库中。',
          '本应用不申请网络访问权限（INTERNET），不会将任何数据上传到服务器，也不会向第三方出售、共享或用于广告追踪。',
        ],
      },
      {
        heading: '二、我们保存哪些数据',
        paragraphs: [
          '保存：你手动录入的账目；自动记账的解析结果（金额、方向、商户摘要、交易单号、发生时间、来源渠道）；账户、分类、预算、周期规则、自动记账规则与设置项；协议同意版本与时间。',
          '不保存：系统通知原文、短信全文（已取消短信通道，不申请短信权限）、微信/支付宝界面原文、截屏图片与截屏文字内容、使用行为统计或设备标识。',
        ],
      },
      {
        heading: '三、自动记账与权限说明',
        paragraphs: [
          '通知使用权：读取微信、支付宝、银行 App 与常用消费类 App 的付款/退款通知，只在内存中解析金额、商户和方向，解析结果才写入数据库；不保存通知原文，不写日志。',
          '无障碍服务：只加载微信（com.tencent.mm）与支付宝（com.eg.android.AlipayGphone），用于在通知被隐藏或没有通知时读取支付/退款页面内容；只在内存中解析，不写日志、不保存页面原文。',
          '微信截屏识别：微信不向无障碍服务暴露界面节点时，应用会在微信支付/账单/退款等结果页截取屏幕，并在本机使用 Google ML Kit 中文文字识别（离线模型）识别文字。截屏只在内存中处理并立即回收，不保存截图、不保存识别原文、不写日志；识别结果中只有金额、商户摘要、交易单号、发生时间等解析结果会进入待确认或流水。',
          '后台保活：前台服务用于保持通知监听与无障碍连接，通知栏会显示「自动记账运行中」。预算提醒仅在你开启并授权通知权限后在本机安排本地提醒。',
          '文件选择与分享：CSV 导入、CSV 导出与完整备份使用系统文件选择器/分享面板，文件只保存在你选择的位置。',
          '本应用不申请读取/写入外部存储、悬浮窗、短信与网络权限，并关闭了系统自动备份（allowBackup=false）。',
        ],
      },
      {
        heading: '四、数据导出、清空与撤回同意',
        paragraphs: [
          '「我的 → 隐私中心」可以查看已采集的数据数量，并清空流水、待确认、自动记账规则或全部数据；可以一键撤回自动记账同意（关闭通知监听与无障碍通道），也可以撤回协议同意。',
          '「我的 → 导出与备份」可导出 CSV 流水或完整备份 JSON，作为你的个人数据副本。',
        ],
      },
      {
        heading: '五、第三方组件',
        paragraphs: [
          '本应用使用的开源与本地组件包括：Expo / React Native、expo-sqlite、expo-notifications、expo-file-system、expo-document-picker、expo-sharing、Google ML Kit 中文文字识别（在设备本机离线运行）。以上组件均不用于广告或用户追踪，本应用不集成任何统计、崩溃上报或广告 SDK。',
        ],
      },
      {
        heading: '六、政策更新与联系方式',
        paragraphs: [
          '本政策更新时会在应用内展示新版本并要求重新同意。如有疑问，请通过应用商店或项目仓库提供的联系方式与我们联系（草案阶段占位）。',
        ],
      },
    ],
  },
  terms: {
    id: 'terms',
    title: '用户协议',
    version: LEGAL_VERSION,
    summary: '使用记账本前请阅读：自动记账结果仅供参考，数据只在本机，请自行备份。',
    sections: [
      {
        heading: '一、服务说明',
        paragraphs: [
          '记账本是一款本地记账工具，提供手动记账、统计、预算、周期账单、自动记账、CSV 导入导出与完整备份恢复等功能。所有数据保存在你的设备本机，应用不联网。',
        ],
      },
      {
        heading: '二、自动记账的准确性',
        paragraphs: [
          '自动记账通过通知、无障碍与本地截屏文字识别解析付款/退款信息，解析结果可能因系统版本、应用版本、文案变化或识图误差而不准确或遗漏。',
          '自动捕获的记录会先进入「待确认」，请你核对后再确认或忽略；命中规则的记录会自动入账，你可以在规则管理中删除或调整规则。',
          '退款按普通收入（分类提示「退款」）进入待确认，不会自动冲正或改写原支出流水。',
          '本应用不能替代银行、支付平台的官方账单；请以官方账单为准，并建议定期通过 CSV 导入对账。',
        ],
      },
      {
        heading: '三、使用规则',
        paragraphs: [
          '你应合法使用本应用，不得利用无障碍服务或通知监听从事任何侵犯他人隐私或违反法律法规的行为。',
          '你可以随时在自动记账页、隐私中心或系统设置中关闭对应通道或撤回权限。',
        ],
      },
      {
        heading: '四、数据与备份',
        paragraphs: [
          '由于数据只保存在本机，卸载应用、清除应用数据或更换设备可能导致数据丢失。',
          '请定期通过「导出与备份」导出完整备份并自行妥善保管；备份文件包含你的账目数据，请勿随意分享给他人。',
        ],
      },
      {
        heading: '五、知识产权与开源组件',
        paragraphs: [
          '本应用的界面、文案与代码的知识产权归开发者所有（草案阶段）。应用使用开源组件，其许可与致谢在「我的 → 关于」中列明。',
        ],
      },
      {
        heading: '六、免责与协议变更',
        paragraphs: [
          '因不可抗力、系统限制、设备故障或用户误操作造成的数据丢失或损失，开发者不承担超出法律规定范围的责任。',
          '本协议更新时会在应用内展示新版本并要求重新同意；不同意新版本时可停止使用本应用。',
          '本协议适用中华人民共和国法律（草案，签署主体与联系方式待补充）。',
        ],
      },
    ],
  },
};

export function getLegalDocument(id: string | null | undefined): LegalDocument | null {
  return isLegalDocId(id) ? LEGAL_DOCUMENTS[id] : null;
}
