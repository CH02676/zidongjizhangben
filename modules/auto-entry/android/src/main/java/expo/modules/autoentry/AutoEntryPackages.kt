package expo.modules.autoentry

/** 原生层只转发白名单应用的通知，避免其它应用的通知内容进入 JS 层。与 TS 侧 packages.ts 保持一致。 */
object AutoEntryPackages {
  const val WECHAT = "com.tencent.mm"
  const val ALIPAY = "com.eg.android.AlipayGphone"

  val BANK_PACKAGES: Set<String> = setOf(
    "cmb.pb",
    "com.icbc",
    "com.chinamworld.main",
    "com.android.bankabc",
    "com.chinamworld.bocmbci",
    "com.bankcomm.Bankcomm",
    "com.yitong.mbank.psbc",
    "com.ecitic.bank.mobile",
    "cn.com.spdb.mobilebank.per",
    "com.cib.cibmb",
    "cn.com.cmbc.newmbank",
    "com.cebbank.mobile.cemb",
    "com.pingan.paces.ccms",
    "com.cgbchina.xpt"
  )

  val APP_PACKAGES: Set<String> = setOf(
    "com.sankuai.meituan",
    "com.dianping.v1",
    "com.taobao.eleme",
    "me.ele",
    "com.taobao.taobao",
    "com.tmall.wireless",
    "com.jingdong.app.mall",
    "com.xunmeng.pinduoduo",
    "com.achievo.vipshop",
    "com.ss.android.ugc.aweme"
  )

  val ALLOWED: Set<String> = BANK_PACKAGES + APP_PACKAGES + setOf(WECHAT, ALIPAY)

  fun isAllowed(packageName: String?): Boolean = packageName != null && packageName in ALLOWED
}
