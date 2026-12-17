// UI strings: Arabic for Dr. Mahmoud (owner), English for the agent
window.I18N = {
  ar: {
    dir: 'rtl', appName: 'متابعة الشراء من الصين',
    login: 'دخول', who: 'من أنت؟', owner: 'د. محمود', agent: 'الوكيل', pin: 'الرقم السري', badPin: 'الرقم السري غير صحيح',
    tabs: { chat: 'المحادثة', items: 'المنتجات', suppliers: 'الموردين', ledger: 'الحسابات', report: 'التقرير', tasks: 'المهام' },
    send: 'إرسال', edPen: 'قلم', edArrow: 'سهم', edBox: 'مربع', edText: 'كتابة', edCrop: 'قص', edCropOk: 'قص', edUndo: 'رجوع', edited: 'معدّلة', search: 'بحث', searchHint: 'اكتب كلمة… عربي أو إنجليزي أو صيني', searchAll: 'كل الوكلاء', searchNone: 'مفيش نتايج', searchCount: '{n} نتيجة · دوس على أي واحدة تروح لها', olderMsgs: 'رسائل أقدم',  editMsg: 'تعديل الرسالة', editFail: 'ما اتعدلتش. جرّب تاني.', tick_sent: 'اتبعتت', tick_delivered: 'وصلت', tick_read: 'اتشافت', typeMsg: 'اكتب رسالة…', typeMsgAi: 'اكتب رسالة… أو اسأل: @مساعد إيه اللي لسه ما اتشراش؟', aiTitle: 'مراجعة المساعد الذكي', aiProof: 'مراجعة الإثبات', aiQc: 'فحص الجودة', photo: 'صورة', uploading: 'بيرفع', upFail: 'فيه {n} ملف ما اترفعش. جرّب تاني.', newItem: 'منتج جديد', newItemTitle: 'طلب منتج جديد', xlsShort: 'إكسل', xlsImport: 'رفع قائمة إكسل', xlsHelp: 'كل سطر في الملف = صنف: الصورة واسم القطعة والعدد. اختار ملف ‎.xlsx‎', xlsPick: 'اختار ملف الإكسل', xlsOther: 'ملف تاني', xlsReading: 'بيقرا الملف…', xlsFound: 'لقيت {n} صنف ({p} بصور). شيل علامة ✓ من أي سطر مش عايزه، وعدّل الاسم أو العدد لو محتاج.', xlsMax: 'أول {n} بس.', xlsNone: 'ملقتش أصناف في الملف. خلّي أول عمود فيه اسم القطعة.', xlsOld: 'ده ملف إكسل قديم ‎(.xls)‎. افتحه واحفظه ‎.xlsx‎ وارفعه تاني.', xlsBig: 'الملف أكبر من ٢٥ ميجا.', xlsBad: 'مقدرتش أقرا الملف ده. لازم يكون ‎.xlsx‎ أو ‎.csv‎', xlsNet: 'النت فصل. جرّب تاني.', xlsRow: 'سطر', xlsNoPic: 'بدون صورة', xlsCreate: 'ابعت {n} صنف للوكيل', xlsSaving: 'بيحفظ…', xlsDone: 'اتعمل {n} صنف واتبعتوا للوكيل ✓',
    title: 'اسم المنتج', qty: 'الكمية', link: 'لينك (اختياري)', create: 'إنشاء وإرسال للوكيل', cancel: 'إلغاء',
    all: 'الكل', back: 'رجوع', open: 'فتح', save: 'حفظ', logout: 'خروج',
    status: { requested: 'لم يُشترَ', bought: 'اشتُري', domestic: 'شحن محلي', warehouse: 'في المخزن', photos: 'الصور وصلت', qc_ok: 'الجودة سليمة', shipped: 'شُحن دولياً', arrived: 'وصل لك', rated: 'تم التقييم' },
    next: { bought: 'تأكيد الشراء', domestic: 'بدأ الشحن المحلي', warehouse: 'وصل المخزن', photos: 'الصور مرفوعة', qc_ok: 'اعتماد الجودة', shipped: 'شُحن دولياً', arrived: 'وصلني', rated: 'حفظ التقييم' },
    need: { quote: 'المواصفات وعرض السعر', approved_quote: 'موافقتك على عرض سعر', supplier: 'بيانات المورد', store_link: 'لينك محل المورد', payment: 'إيصال الدفع / صفحة الطلب', supplier_card: 'كارت المورد (تحويل مباشر)', price: 'سعر القطعة', tracking_no: 'رقم الشحنة المحلية', warehouse_photo: 'صور المخزن', qc_media: 'صور/فيديو من كل الجهات', rating: 'تقييمك' },
    proofType: { store_link: 'لينك المحل', payment: 'إيصال الدفع', supplier_card: 'كارت المورد', warehouse_photo: 'صورة المخزن', qc_media: 'فحص الجودة', chat_screenshot: 'لقطة محادثة مع المورد', tracking: 'تتبع' },
    missingTitle: 'ناقص من الوكيل', proofs: 'الإثباتات', steps: 'المراحل', cost: 'التكلفة الكاملة', supplier: 'المورد',
    goods: 'سعر البضاعة', domestic: 'الشحن المحلي', commission: 'عمولة الوكيل', totalRmb: 'الإجمالي باليوان', intl: 'الشحن الدولي (ج.م)', customs: 'الجمارك (ج.م)', totalEgp: 'الإجمالي بالجنيه', unitEgp: 'تكلفة القطعة', sell: 'سعر البيع (ج.م)', margin: 'هامش الربح', rate: 'سعر اليوان بالجنيه',
    rating: 'تقييمك بعد الوصول', good: 'ممتاز', ok: 'متوسط', bad: 'سيئ', note: 'ملاحظة',
    awaitingAlert: '{n} منتج مستني موافقتك على عرض السعر', needsYou: 'مستني موافقتك', notifAsk: 'فعّل التنبيهات عشان يوصلك صوت وإشعار', notifOn: 'تفعيل', wxAgentOn: 'إشعار ويتشات ✓', wxAgentOff: 'إشعار ويتشات ✗', wxTitle: 'إشعارات على ويتشات', wxStep1: '١. افتح', wxStep2: '٢. امسح الكود بويتشات وتابع الحساب، وانسخ الـ token', wxStep3: '٣. الصقه هنا', wxSave: 'حفظ', wxSaved: 'اتبعت رسالة تجربة على ويتشات', wxFail: 'ما اشتغلش، اتأكد من الـ token', wxOn: 'إشعارات ويتشات شغالة', wxOff: 'إيقاف', notifReady: 'الإشعارات شغالة، حتى والبرنامج مقفول', pushTest: 'جرّب', pushTestSent: 'اتبعت إشعار تجربة، لازم يظهر فوق دلوقتي', pushTestFail: 'الإشعار ما اتبعتش. افتح البرنامج من كروم (مش من جوه واتساب أو ويتشات) وجرّب تاني.', notifNoSupport: 'المتصفح ده مش بيدعم الإشعارات. افتح الرابط في كروم.', notifBlocked: 'التنبيهات مقفولة من إعدادات المتصفح. فعّلها من إعدادات الموقع.', 
    confirmAsk: '', confirmYes: '', confirmNo: '', markedNotYet: '', ownerPending: 'مستني الوكيل يأكد إنه استلم {x}', ownerRejected: 'الوكيل قال إن {x} لسه ماوصلوش', waitConfirm: 'مستني تأكيد الوكيل', notArrived: 'الوكيل قال ماوصلش', confirmedTag: 'الوكيل أكّد', 
    payTitle: 'الدفع للمورد', payKind: { deposit: 'عربون / مقدم', final: 'سداد المتبقي', full: 'دفع كامل' }, payTotal: 'الإجمالي', payPaid: 'المدفوع', payLeft: 'المتبقي', payDue: 'ميعاد سداد المتبقي', payLate: 'متأخر، كان ميعاده', noDue: 'مش محدد', paidFull: 'مدفوع بالكامل', addPayment: 'تسجيل دفعة', duesTitle: 'متبقي للموردين', 
    balOkOwner: 'الرصيد عند {name}', balNegOwner: '{name} دافع من جيبه', balNegOwnerSub: 'ليه عندك {x} · محتاج تحوّل له', balOkAgent: 'Available balance', balNegAgent: 'You paid from your own money', balNegAgentSub: 'Dr. Mahmoud owes you {x}', transferArrived: 'تحويل وصل', addTransferHint: 'اكتب المبلغ باليوان ثم حفظ. مش هيتحسب في الرصيد غير لما الوكيل يأكد إنه استلمه.', transferReceipt: 'إيصال التحويل', amountNeeded: 'اكتب المبلغ', inclCommission: 'شامل العمولة', balAfter: 'الرصيد بعدها', del: 'مسح', sureDelete: 'متأكد؟ دوس تاني', sentAgent: 'Received', sent: 'حوّلت له', spent: 'صرف', balance: 'الرصيد عنده', unproven: 'مشتريات بدون إيصال', addTransfer: 'تسجيل تحويل وصل للوكيل', amount: 'المبلغ (يوان)',
    orders: 'طلبات', score: 'الدرجة', warn: 'تحذير: جودة أو التزام ضعيف', avgDays: 'متوسط أيام الشحن المحلي',
    week: 'هذا الأسبوع', newItems: 'منتجات جديدة', toWarehouse: 'وصلت المخزن', weekSpent: 'مصروف الأسبوع', attention: 'محتاج انتباهك', consolidate: 'اقتراح تجميع شحنة', consolidateText: 'جاهز للشحن: {ready}. في الطريق للمخزن: {soon}. لو انتظرت وشحنتهم مع بعض توفر في الشحن الدولي.',
    notifications: 'التنبيهات', runReminders: 'تشغيل التذكير الآن', empty: 'لا يوجد شيء بعد', settings: 'الإعدادات',
    paymentMethod: 'طريقة الدفع', pm: { platform: 'من خلال المنصة (1688/Taobao)', alipay_direct: 'Alipay مباشر', wechat_pay: 'WeChat Pay مباشر', bank_direct: 'تحويل بنكي مباشر' },
    supName: 'اسم المحل', platform: 'المنصة', contact: 'التواصل', upload: 'رفع', addLink: 'إضافة لينك', courier: 'شركة الشحن', trackingNo: 'رقم الشحنة', unitPrice: 'سعر القطعة (يوان)', domShip: 'الشحن المحلي (يوان)',
    quotes: 'المواصفات وعروض الأسعار', specRequest: 'محتاج تعرف إيه؟', specRequestHint: 'مثال: Voltage 220V, warranty, CE certificate, accessories, catalog', writeEnglish: 'اكتب بالإنجليزي لأن الوكيل بيقرا إنجليزي (الترجمة التلقائية هتشتغل لما المساعد الذكي يتفعّل).', askQuote: 'اطلب مواصفات وعرض سعر', askAgain: 'ابعت الطلب تاني', quoteRequested: 'اتطلب من الوكيل', noOffers: 'مستني عروض الوكيل', offer: 'عرض', price1: 'سعر القطعة', totalFor: 'الإجمالي لكمية', moq: 'أقل كمية', leadDays: 'مدة التجهيز (أيام)', approve: 'موافق، اشتريه', reject: 'رفض', rejectWhy: 'سبب الرفض (اختياري)', addOffer: 'إضافة عرض', attachment: 'مرفق', specs: 'المواصفات', specsHint: '', photoOrPdf: 'صورة أو كتالوج', specsPriceRequired: 'اكتب المواصفات والسعر', sendOffer: 'إرسال العرض',
        updTitle: 'تحديث البرنامج', updNow: 'تحديث الآن', updAvailable: '✨ فيه تحديث جديد', updLatest: '✓ عندك آخر نسخة', updRunning: '⏳ جاري التحديث… دقيقة أو اتنين، سيب الصفحة مفتوحة', updRestarting: '⏳ البرنامج بيعيد التشغيل…', updDone: '✅ اتحدّث بنجاح', updReload: 'افتح النسخة الجديدة', updFailed: '⚠️ التحديث ما كملش، ابعت صورة للسطور تحت', updLog: 'التفاصيل', updOffline: 'مش قادر أوصل للسيرفر', updNotInstalled: 'زرار التحديث محتاج تشغيل أمر الترمنال مرة أخيرة',
    onlineNow: 'متصل الآن', lastSeen: 'آخر ظهور من', minutes: 'دقيقة', hours: 'ساعة', days: 'يوم', neverSeen: 'لسه ما دخلش البرنامج',
    devices: 'الأجهزة المسموح لها', devicesHint: 'أي حد يدخل من موبايل أو كمبيوتر جديد لازم توافق عليه هنا الأول، حتى لو معاه الرقم السري.', thisDevice: 'الجهاز ده', requested: 'طلب الدخول', approveDev: 'موافقة', rejectDev: 'رفض', removeDev: 'شيل الجهاز ده',
    devStatus: { pending: 'مستني موافقتك', approved: 'مسموح', rejected: 'مرفوض' }, devErr: { current_device: 'مينفعش تشيل الجهاز اللي إنت فاتح منه دلوقتي' }, devPendingBanner: '{n} جهاز جديد مستني موافقتك · اضغط هنا',
    weakPin: 'رقمك السري ضعيف', weakPinHint: 'غيّره لـ ٦ أرقام أو أكتر من «تغيير الرقم السري» تحت.', changePin: 'تغيير الرقم السري', curPin: 'الرقم الحالي', newPin: 'الرقم الجديد (٦ أرقام أو أكتر)', newPin2: 'اكتب الرقم الجديد تاني', pinMismatch: 'الرقمين مش زي بعض', pinChanged: '✅ اتغيّر. الأجهزة التانية هتحتاج تدخل بالرقم الجديد.',
    pinErr: { bad_pin: 'الرقم الحالي غلط', pin_short: 'لازم ٦ أرقام أو أكتر', pin_taken: 'الرقم ده مستخدم، اختار غيره', locked: 'محاولات غلط كتير، استنى ١٥ دقيقة' },
    agents: 'الوكلاء', addAgent: 'إضافة وكيل', editAgent: 'تعديل الوكيل', agentName: 'اسم الوكيل', agentPin: 'الرقم السري للوكيل', pinKeep: 'سيبه فاضي لو مش هتغيّره', agentPinHint: 'أرقام بس، ٦ أرقام أو أكتر. ابعته للوكيل مع رابط البرنامج، وأول ما يدخل هتوافق على جهازه.', commissionPct: 'العمولة ٪',
    edit: 'تعديل', stop: 'إيقاف', activate: 'تشغيل', inactive: 'موقوف', sendTo: 'ابعت لـ', sentTo: 'اتبعت لـ', compare: 'مقارنة العروض', totalWithCom: 'بالعمولة', daysShort: 'أيام',
    perAgent: 'مقارنة الوكلاء', openOrders: 'مفتوحة', offersN: 'عروض', approvedN: 'اتختار', score: 'التقييم',
    agentErr: { pin_taken: 'الرقم السري ده مستخدم، اختار رقم تاني', name_pin: 'اكتب الاسم ورقم سري ٦ أرقام أو أكتر', last_agent: 'لازم يفضل وكيل واحد شغال على الأقل' },
    hintApproved: 'وافقت على عرض، الوكيل يشتري', hintWaitingOwner: 'عرض سعر مستني موافقتك', hintWaitingAgent: '', hintRequested: 'مستني عروض الوكيل', hintAddOffer: '',
    quoteStatus: { offered: 'مستني موافقتك', approved: 'موافق عليه', rejected: 'مرفوض', not_chosen: 'لم يُختر' },
  },
  en: {
    dir: 'ltr', appName: 'China Purchase Tracker',
    login: 'Log in', who: 'Who are you?', owner: 'Dr. Mahmoud', agent: 'Agent', pin: 'PIN', badPin: 'Wrong PIN',
    tabs: { chat: 'Chat', items: 'Items', suppliers: 'Suppliers', ledger: 'Account', report: 'Report', tasks: 'Tasks' },
    send: 'Send', edPen: 'Pen', edArrow: 'Arrow', edBox: 'Box', edText: 'Text', edCrop: 'Crop', edCropOk: 'Crop', edUndo: 'Undo', edited: 'edited', search: 'Search', searchHint: 'Type a word…', searchAll: 'All agents', searchNone: 'No results', searchCount: '{n} found · tap one to open it', olderMsgs: 'Older messages',  editMsg: 'Edit message', editFail: 'Could not edit. Please try again.', tick_sent: 'Sent', tick_delivered: 'Delivered', tick_read: 'Seen', typeMsg: 'Type a message…', typeMsgAi: 'Type a message… or ask @ai', aiTitle: 'Assistant checks', aiProof: 'Proof check', aiQc: 'Quality check', photo: 'Photo', uploading: 'Uploading', upFail: '{n} file(s) failed to upload. Please try again.', newItem: 'New item', newItemTitle: 'New item request',
    title: 'Product name', qty: 'Quantity', link: 'Link (optional)', create: 'Create', cancel: 'Cancel',
    all: 'All', back: 'Back', open: 'Open', save: 'Save', logout: 'Log out',
    status: { requested: 'Not bought', bought: 'Bought', domestic: 'Domestic shipping', warehouse: 'At warehouse', photos: 'Photos sent', qc_ok: 'QC passed', shipped: 'Shipped', arrived: 'Arrived', rated: 'Rated' },
    next: { bought: 'Mark as bought', domestic: 'Shipped to warehouse', warehouse: 'Received at warehouse', photos: 'Photos uploaded', qc_ok: 'Approve QC', shipped: 'Shipped internationally', arrived: 'Arrived', rated: 'Save rating' },
    need: { quote: 'Specifications & price offer', approved_quote: "Dr. Mahmoud's approval of an offer", supplier: 'Supplier details', store_link: 'Supplier store link', payment: 'Order page or payment receipt', supplier_card: "Supplier's shop page / card (direct transfer)", price: 'Unit price', tracking_no: 'Domestic tracking number', warehouse_photo: 'Warehouse photos', qc_media: 'Photos/video from all sides', rating: 'Rating' },
    proofType: { store_link: 'Store link', payment: 'Payment receipt', supplier_card: 'Supplier card', warehouse_photo: 'Warehouse photo', qc_media: 'QC photo/video', chat_screenshot: 'Supplier chat screenshot', tracking: 'Tracking' },
    missingTitle: 'Please upload', proofs: 'Proofs', steps: 'Stages', cost: 'Cost', supplier: 'Supplier',
    goods: 'Goods', domestic: 'Domestic shipping', commission: 'Commission', totalRmb: 'Total (RMB)', intl: 'International (EGP)', customs: 'Customs (EGP)', totalEgp: 'Total (EGP)', unitEgp: 'Unit cost', sell: 'Sell price (EGP)', margin: 'Margin', rate: 'EGP per RMB',
    rating: 'Rating', good: 'Good', ok: 'OK', bad: 'Bad', note: 'Note',
    awaitingAlert: '{n} item(s) waiting for approval', needsYou: 'Needs approval', notifAsk: 'Turn on alerts to get a sound and a notification', notifOn: 'Turn on', wxAgentOn: 'WeChat alerts ✓', wxAgentOff: 'WeChat alerts ✗', wxTitle: 'Get alerts in WeChat (recommended)', wxStep1: '1. Open', wxStep2: '2. Log in with WeChat, follow the pushplus account, and copy your token', wxStep3: '3. Paste it here', wxSave: 'Save', wxSaved: 'A test message was sent to your WeChat', wxFail: 'Did not work. Check the token.', wxOn: 'WeChat alerts are on', wxOff: 'Turn off', notifReady: 'Notifications are on, even when the app is closed', pushTest: 'Test', pushTestSent: 'A test notification was sent', pushTestFail: 'Could not send. Open the app in Chrome or Safari and try again.', notifNoSupport: 'This browser cannot show notifications. Open the link in Chrome.', notifBlocked: 'Alerts are blocked in the browser settings.', 
    confirmAsk: 'Dr. Mahmoud sent you {x}. Did it arrive?', confirmYes: 'Received', confirmNo: 'Not yet', markedNotYet: 'You marked it as not arrived yet. Press Received when it arrives.', waitConfirm: 'Waiting for your confirmation', notArrived: 'Not arrived yet', confirmedTag: 'Confirmed', 
    payTitle: 'Payment to supplier', payKind: { deposit: 'Deposit / down payment', final: 'Remaining balance', full: 'Full payment' }, payTotal: 'Total', payPaid: 'Paid', payLeft: 'Remaining', payDue: 'Balance due date', payLate: 'Overdue, was due', noDue: 'not set', paidFull: 'Fully paid', addPayment: 'Add payment', duesTitle: 'Balances due to suppliers', 
    balOkOwner: 'Balance with {name}', balNegOwner: '{name} paid from own money', balNegOwnerSub: 'Owed: {x}', balOkAgent: 'Available balance', balNegAgent: 'You paid from your own money', balNegAgentSub: 'Dr. Mahmoud owes you {x}. It will be covered by the next transfer.', transferArrived: 'Transfer received', addTransferHint: '', transferReceipt: 'Transfer receipt', amountNeeded: 'Enter the amount', inclCommission: 'incl. commission', balAfter: 'Balance after', del: 'Delete', sureDelete: 'Sure? Tap again', sentAgent: 'Received from Dr. Mahmoud', sent: 'Received', spent: 'Spent', balance: 'Balance', unproven: 'Purchases without receipt', addTransfer: 'Add transfer', amount: 'Amount (RMB)',
    orders: 'orders', score: 'Score', warn: 'Warning: weak quality or reliability', avgDays: 'Avg domestic shipping days',
    week: 'This week', newItems: 'New items', toWarehouse: 'At warehouse', weekSpent: 'Spent', attention: 'Needs attention', consolidate: 'Consolidation', consolidateText: 'Ready: {ready}. On the way: {soon}.',
    notifications: 'Notifications', runReminders: 'Run reminders now', empty: 'Nothing yet', settings: 'Settings',
    paymentMethod: 'Payment method', pm: { platform: 'Through platform (1688/Taobao)', alipay_direct: 'Alipay direct transfer', wechat_pay: 'WeChat Pay direct transfer', bank_direct: 'Bank direct transfer' },
    supName: 'Store name', platform: 'Platform', contact: 'Contact', upload: 'Upload', addLink: 'Add link', courier: 'Courier', trackingNo: 'Tracking number', unitPrice: 'Unit price (RMB)', domShip: 'Domestic shipping (RMB)',
    quotes: 'Specifications & price offers', specRequest: 'Dr. Mahmoud asks for', specRequestHint: '', writeEnglish: '', askQuote: 'Ask for specs & quote', askAgain: 'Ask again', quoteRequested: 'Requested', noOffers: 'No offers yet. Press "Add offer".', offer: 'Offer', price1: 'Unit price', totalFor: 'Total for qty', moq: 'MOQ', leadDays: 'Lead time (days)', approve: 'Approve', reject: 'Reject', rejectWhy: 'Reason (optional)', addOffer: 'Add offer', attachment: 'Attachment', specs: 'Specifications', specsHint: 'Model, power, voltage, size, material, warranty, certificates (CE/FDA), accessories…', photoOrPdf: 'Photo or catalog (PDF)', specsPriceRequired: 'Please fill specifications and price', sendOffer: 'Send offer',
        onlineNow: 'online now', lastSeen: 'last seen', minutes: 'min ago', hours: 'h ago', days: 'days ago', neverSeen: 'not seen yet',
    compare: 'Compare', totalWithCom: 'Incl. commission', daysShort: 'Days', sendTo: 'Send to', sentTo: 'Sent to', agentErr: {},
    hintApproved: 'Offer approved: buy it', hintWaitingOwner: '', hintWaitingAgent: 'offer(s) waiting for Dr. Mahmoud', hintRequested: '', hintAddOffer: 'Add your offer (specs & price)',
    quoteStatus: { offered: 'Waiting for approval', approved: 'APPROVED: buy this', rejected: 'Rejected', not_chosen: 'Not chosen' },
  }
};
// Simplified Chinese for the agents. Anything not listed here falls back to English.
(function () {
  const zh = {
    dir: 'ltr', appName: '中国采购跟踪',
    login: '登录', who: '你是谁？', owner: 'Mahmoud 医生', agent: '代理', pin: '密码', badPin: '密码错误',
    tabs: { chat: '聊天', items: '商品', suppliers: '供应商', ledger: '账户', report: '报告', tasks: '任务' },
    send: '发送', edPen: '画笔', edArrow: '箭头', edBox: '方框', edText: '文字', edCrop: '裁剪', edCropOk: '裁剪', edUndo: '撤销', edited: '已编辑', search: '搜索', searchHint: '输入关键词…', searchAll: '全部代理', searchNone: '没有结果', searchCount: '找到 {n} 条 · 点击查看', olderMsgs: '更早的消息',  editMsg: '编辑消息', editFail: '编辑失败，请重试。', tick_sent: '已发送', tick_delivered: '已送达', tick_read: '已读', typeMsg: '输入消息…', typeMsgAi: '输入消息… 或问 @ai', aiTitle: '助手检查', aiProof: '凭证检查', aiQc: '质检', photo: '照片', uploading: '正在上传', upFail: '有 {n} 个文件上传失败，请重试。', newItem: '新商品', newItemTitle: '新商品需求',
    title: '商品名称', qty: '数量', link: '链接（可选）', create: '创建', cancel: '取消',
    all: '全部', back: '返回', open: '打开', save: '保存', logout: '退出',
    status: { requested: '未购买', bought: '已购买', domestic: '国内运输中', warehouse: '已到仓库', photos: '已发照片', qc_ok: '质检通过', shipped: '已发国际', arrived: '已到达', rated: '已评价' },
    next: { bought: '标记为已购买', domestic: '已发往仓库', warehouse: '仓库已收货', photos: '照片已上传', qc_ok: '质检通过', shipped: '已国际发货', arrived: '已到达', rated: '保存评价' },
    need: { quote: '规格和报价', approved_quote: 'Mahmoud 医生批准报价', supplier: '供应商信息', store_link: '供应商店铺链接', payment: '订单页面或付款凭证', supplier_card: '供应商店铺页/名片（直接转账）', price: '单价', tracking_no: '国内快递单号', warehouse_photo: '仓库照片', qc_media: '各个角度的照片/视频', rating: '评价' },
    proofType: { store_link: '店铺链接', payment: '付款凭证', supplier_card: '供应商名片', warehouse_photo: '仓库照片', qc_media: '质检照片/视频', chat_screenshot: '与供应商聊天截图', tracking: '物流' },
    missingTitle: '请上传', proofs: '凭证', steps: '进度', cost: '费用', supplier: '供应商',
    goods: '货款', domestic: '国内运费', commission: '佣金', totalRmb: '合计（人民币）', intl: '国际运费（埃镑）', customs: '关税（埃镑）', totalEgp: '合计（埃镑）', unitEgp: '单件成本', sell: '售价（埃镑）', margin: '利润', rate: '埃镑/人民币',
    rating: '评价', good: '好', ok: '一般', bad: '差', note: '备注',
    notifAsk: '开启提醒，收到声音和通知', notifOn: '开启', wxAgentOn: '微信通知 ✓', wxAgentOff: '微信通知 ✗', wxTitle: '在微信里接收新需求和消息提醒（推荐）', wxStep1: '1. 打开', wxStep2: '2. 用微信登录，关注 pushplus 公众号，复制你的 token', wxStep3: '3. 粘贴到这里，点保存', wxSave: '保存', wxSaved: '已发送测试消息到你的微信', wxFail: '失败，请检查 token', wxOn: '微信通知已开启：新需求和新消息会发到你的微信', wxOff: '关闭', notifReady: '通知已开启（关闭应用也能收到）', pushTest: '测试', pushTestSent: '已发送测试通知', pushTestFail: '发送失败。请用手机浏览器打开后重试。', notifNoSupport: '此浏览器不支持通知（微信内置浏览器不支持）。请在手机浏览器中打开。', notifBlocked: '浏览器设置中已关闭提醒。', 
    confirmAsk: 'Mahmoud 医生给你转了 {x}，到账了吗？', confirmYes: '已收到', confirmNo: '还没到', markedNotYet: '你已标记为还没到账。到账后请点“已收到”。', waitConfirm: '等待你确认', notArrived: '还没到账', confirmedTag: '已确认', 
    payTitle: '付款给供应商', payKind: { deposit: '定金 / 首付款', final: '尾款', full: '全款' }, payTotal: '总额', payPaid: '已付', payLeft: '剩余', payDue: '尾款到期日', payLate: '已逾期，到期日', noDue: '未设置', paidFull: '已全部付清', addPayment: '添加付款', duesTitle: '应付供应商余款', 
    balOkAgent: '可用余额', balNegAgent: '你自己垫付了', balNegAgentSub: 'Mahmoud 医生欠你 {x}，下次转账会补上。', transferArrived: '转账已到账', transferReceipt: '转账凭证', inclCommission: '含佣金', balAfter: '之后余额', sentAgent: 'Mahmoud 医生转来', sent: '已收到', spent: '已花费', balance: '余额', unproven: '没有凭证的采购', addTransfer: '添加转账', amount: '金额（人民币）',
    orders: '订单', score: '评分', warn: '注意：质量或可靠性差', avgDays: '国内运输平均天数',
    week: '本周', newItems: '新商品', toWarehouse: '在仓库', weekSpent: '花费', attention: '需要处理', consolidate: '合并发货', consolidateText: '已就绪：{ready}。在路上：{soon}。',
    notifications: '通知', runReminders: '立即发送提醒', empty: '暂无内容', settings: '设置',
    paymentMethod: '付款方式', pm: { platform: '通过平台（1688/淘宝）', alipay_direct: '支付宝直接转账', wechat_pay: '微信直接转账', bank_direct: '银行直接转账' },
    supName: '店铺名称', platform: '平台', contact: '联系方式', upload: '上传', addLink: '添加链接', courier: '快递公司', trackingNo: '快递单号', unitPrice: '单价（人民币）', domShip: '国内运费（人民币）',
    quotes: '规格和报价', specRequest: 'Mahmoud 医生需要', askQuote: '索取规格和报价', askAgain: '再次索取', quoteRequested: '已索取', noOffers: '还没有报价。请点“添加报价”。', offer: '报价', price1: '单价', totalFor: '数量合计', moq: '起订量', leadDays: '交期（天）', approve: '批准', reject: '拒绝', rejectWhy: '原因（可选）', addOffer: '添加报价', attachment: '附件', specs: '规格', specsHint: '型号、功率、电压、尺寸、材质、保修、证书（CE/FDA）、配件…', photoOrPdf: '照片或产品目录（PDF）', specsPriceRequired: '请填写规格和价格', sendOffer: '发送报价',
    onlineNow: '在线', lastSeen: '最后在线', minutes: '分钟前', hours: '小时前', days: '天前', neverSeen: '还没上线',
    compare: '对比', totalWithCom: '含佣金', daysShort: '天', sendTo: '发送给', sentTo: '已发送给',
    hintApproved: '报价已批准：请购买', hintWaitingAgent: '个报价等待 Mahmoud 医生批准', hintAddOffer: '请添加你的报价（规格和价格）',
    quoteStatus: { offered: '等待批准', approved: '已批准：请购买', rejected: '已拒绝', not_chosen: '未选中' },
    langName: '中文', voice: '语音', recording: '点击发送', micDenied: '无法使用麦克风。请在浏览器设置中允许麦克风。', tasksHintApproved: '报价已批准：请购买，然后标记为已购买。', tasksHintQuote: 'Mahmoud 医生需要规格和报价：打开并点击“添加报价”。', tasksHintNew: '新需求：找到最好的报价并添加。', original: '原文', allDone: '全部完成，谢谢！',
  };
  const merge = (base, over) => { const out = { ...base }; for (const [k, v] of Object.entries(over)) out[k] = v && typeof v === 'object' && !Array.isArray(v) ? merge(base[k] || {}, v) : v; return out; };
  window.I18N.zh = merge(window.I18N.en, zh);
  Object.assign(window.I18N.en, { langName: 'English', voice: 'Voice', recording: 'tap to send', micDenied: 'Microphone is blocked. Please allow it in the browser settings.', tasksHintApproved: 'Offer approved: buy it, then mark as bought.', tasksHintQuote: 'Dr. Mahmoud asks for specifications and a price offer: open and press "Add offer".', tasksHintNew: 'New request: find the best offer and add it as an offer.', original: 'Original' });
  Object.assign(window.I18N.ar, { langName: 'عربي', voice: 'صوت', recording: 'دوس للإرسال', micDenied: 'المايك مقفول. اسمح بيه من إعدادات المتصفح.', original: 'الأصل' });
})();
// Changing the product photo
(() => {
  Object.assign(window.I18N.ar, { phProduct: 'صورة المنتج', phChange: 'تغيير الصورة', phAdd: 'إضافة صورة', phRemove: 'حذف الصورة', phRemoveQ: 'أحذف صورة المنتج دي؟', phMakeMain: 'اجعلها صورة المنتج', phChanged: '✓ الصورة اتغيرت ووصلت للوكيل' });
  const en = { phProduct: 'Product photo', phChange: 'Change photo', phAdd: 'Add photo', phRemove: 'Remove photo', phRemoveQ: 'Remove this product photo?', phMakeMain: 'Make this the product photo', phChanged: '✓ Photo changed' };
  const zh = { phProduct: '产品图片', phChange: '更换图片', phAdd: '添加图片', phRemove: '删除图片', phRemoveQ: '删除这张产品图片？', phMakeMain: '设为产品图片', phChanged: '✓ 图片已更换' };
  Object.assign(window.I18N.en, en);
  if (window.I18N.zh) Object.assign(window.I18N.zh, zh);
})();
// Supplier self-registration links (owner screens)
(function () {
  const F = (o) => o;
  Object.assign(window.I18N.ar, { invNew: 'رابط تسجيل مورد', invLabel: 'هتشتري منه إيه؟ (عشان تعرفه)', invLabelPh: 'مثال: فلاش لامب', invMake: 'اعمل الرابط', copy: 'نسخ الرابط', copied: 'اتنسخ', done: 'تمام', invHint: 'ابعته للمورد على WeChat. بيشتغل مرة واحدة بس ولمدة ٧ أيام.', invTooMany: 'عندك روابط مفتوحة كتير. الغي القديمة الأول.', invOpen: 'روابط لسه ما اتملتش', invUntil: 'شغال لحد', revoke: 'إلغاء', sureRevoke: 'متأكد؟ دوس تاني', supPending: 'مستني موافقتك', supSent: 'المورد بعتها', supApprove: 'موافق، ضيفه', supProductTitle: 'المنتج اللي بنشتريه منه', supShow: 'البيانات',
    supF: F({ contact_name: 'الشخص', phone: 'الموبايل', wechat: 'WeChat', email: 'الإيميل', address: 'العنوان', products: 'بيبيع', bank_name: 'البنك', account_name: 'اسم الحساب', bank_account: 'رقم الحساب', alipay: 'Alipay', notes: 'ملاحظات' }) });
  const en = { invNew: 'Supplier sign-up link', invLabel: 'What will you buy from them?', invLabelPh: 'e.g. flash lamp', invMake: 'Make link', copy: 'Copy link', copied: 'Copied', done: 'Done', invHint: 'Send it on WeChat. It works once, for 7 days.', invTooMany: 'Too many open links. Revoke old ones first.', invOpen: 'Links not used yet', invUntil: 'valid until', revoke: 'Revoke', sureRevoke: 'Sure? Tap again', supPending: 'Waiting for approval', supSent: 'Sent by supplier', supApprove: 'Approve', supProductTitle: 'Product we buy', supShow: 'Details',
    supF: { contact_name: 'Contact', phone: 'Mobile', wechat: 'WeChat', email: 'Email', address: 'Address', products: 'Sells', bank_name: 'Bank', account_name: 'Account name', bank_account: 'Account no.', alipay: 'Alipay', notes: 'Notes' } };
  Object.assign(window.I18N.en, en);
  if (window.I18N.zh) Object.assign(window.I18N.zh, en);
})();
// Account summary (who paid what, what is left) and the photo strip on the item page
(function () {
  Object.assign(window.I18N.ar, { acTitle: 'الحساب ببساطة', acYouSent: 'إنت حوّلت له (وصل)', acPending: 'تحويل لسه مستني تأكيده', acHePaid: 'هو دفع للموردين والشحن', acCom: 'عمولته', acTotalOut: 'إجمالي اللي اتصرف', acLeftPos: 'الباقي معاه من فلوسك', acLeftNeg: 'إنت مديون له', acLeftZero: 'الحساب خالص', acDues: 'لسه للموردين (بالعمولة)', acNeedMore: 'محتاج تحوّل له كمان', acEnough: 'الرصيد اللي معاه يكفي', acOpen: 'تفاصيل كل حركة تحت', photosTitle: 'صور المنتج', phMain: 'الصورة الأصلية', phOffer: 'عرض', phChat: 'شات', phProof: 'إثبات' });
  const en = { acTitle: 'Account summary', acYouSent: 'Received from Dr. Mahmoud', acPending: 'Transfer waiting for your confirmation', acHePaid: 'You paid suppliers + shipping', acCom: 'Commission', acTotalOut: 'Total spent', acLeftPos: 'Left with you', acLeftNeg: 'Dr. Mahmoud owes you', acLeftZero: 'Settled', acDues: 'Still owed to suppliers (with commission)', acNeedMore: 'Extra money needed', acEnough: 'Your balance covers it', acOpen: 'Every entry is listed below', photosTitle: 'Photos', phMain: 'Original', phOffer: 'Offer', phChat: 'Chat', phProof: 'Proof' };
  const zh = { acTitle: '账目汇总', acYouSent: 'Mahmoud 医生转来（已到账）', acPending: '待你确认的转账', acHePaid: '你付给供应商 + 运费', acCom: '佣金', acTotalOut: '总花费', acLeftPos: '你手上剩余', acLeftNeg: 'Mahmoud 医生欠你', acLeftZero: '已结清', acDues: '还欠供应商（含佣金）', acNeedMore: '还需要转账', acEnough: '你的余额够用', acOpen: '每一笔明细在下面', photosTitle: '图片', phMain: '原图', phOffer: '报价', phChat: '聊天', phProof: '凭证' };
  Object.assign(window.I18N.en, en);
  if (window.I18N.zh) Object.assign(window.I18N.zh, zh);
})();
(function () {
  Object.assign(window.I18N.ar, { acHow: 'إزاي اتحسب:', orTitle: 'الأوردرات: اتدفع كام وباقي كام', orPart: 'مدفوع مقدم، وعليه باقي', orNone: 'لسه ما اتدفعش', orNoPriceG: 'السعر مش متسجل', orFullG: 'مدفوع بالكامل', orLeft: 'باقي', orFull: 'خالص', orPaid: 'اتدفع', orNoPrice: 'مفيش سعر' });
  const en = { acHow: 'How it is calculated:', orTitle: 'Orders: paid and still owed', orPart: 'Deposit paid, balance still owed', orNone: 'Not paid yet', orNoPriceG: 'No price entered', orFullG: 'Fully paid', orLeft: 'Owed', orFull: 'Paid', orPaid: 'Paid', orNoPrice: 'No price' };
  const zh = { acHow: '计算方式：', orTitle: '订单：已付和未付', orPart: '已付定金，还有尾款', orNone: '还没付款', orNoPriceG: '没有价格', orFullG: '已全额付款', orLeft: '未付', orFull: '已付清', orPaid: '已付', orNoPrice: '没有价格' };
  Object.assign(window.I18N.en, en);
  if (window.I18N.zh) Object.assign(window.I18N.zh, zh);
})();
// Several photos and videos for one product
(() => {
  Object.assign(window.I18N.ar, { phAddMany: 'صور وفيديوهات', phManyHint: 'تقدر تختار كذا صورة وفيديو مرة واحدة. أول صورة هي صورة المنتج.', phAdded: '✓ اتضافت ووصلت للوكيل', phRemoveVidQ: 'أحذف الفيديو ده؟' });
  const en = { phAddMany: 'Photos & videos', phManyHint: 'You can pick several photos and videos at once. The first photo is the product photo.', phAdded: '✓ Added', phRemoveVidQ: 'Remove this video?' };
  const zh = { phAddMany: '图片和视频', phManyHint: '可以一次选择多张图片和视频，第一张图片为产品图片。', phAdded: '✓ 已添加', phRemoveVidQ: '删除这个视频？' };
  Object.assign(window.I18N.en, en);
  if (window.I18N.zh) Object.assign(window.I18N.zh, zh);
})();
