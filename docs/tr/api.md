# Web ve API

`repox serve`, `127.0.0.1` üzerinde bir sunucu başlatır. Web arayüzü ve API aynı adresi kullanır.

## Erişim

Oturum açma yoktur. `http://127.0.0.1:4173` adresini açın. Başka bilgisayarlar bağlanamaz. Sunucu ayrıca `Host`, `Origin` ve `Sec-Fetch-Site` başlıklarını denetler; aynı tarayıcıda açık olan başka bir site kodunuzu okuyamaz.

Sunucu çalışırken bu bilgisayardaki diğer programlar ve kullanıcı hesapları ona erişebilir. Özellikle ortak kullanılan bir makinede, işiniz bitince Ctrl+C ile durdurun.

## Uç noktalar

Tüm yollar `/api/v1` ile başlar. `project`, `/projects` yanıtındaki numaradır ve varsayılanı `0` değeridir. `redact=paths` adları gizler.

| İstek | Parametreler | Yanıt |
| --- | --- | --- |
| `GET /projects` | | Açık projeler: `id`, `name` ve `downloaded` |
| `POST /projects` | `address` (herkese açık GitHub deposu) | İndirme bitince yeni proje |
| `DELETE /projects` | `project` | Kalan projeler |
| `GET /report` | `project`, `redact` | Rapor |
| `POST /analyze` | `project`, `redact` | Yeniden üretilmiş rapor |
| `GET /impact` | `target` (`dosya` veya `dosya#sembol`) | Etkilenen dosyalar ve puan |
| `GET /source` | `path`, `line` | `line` çevresinde en çok 11 satır, kimlik bilgileri maskeli |
| `GET /revisions` | `project` | Dallar, etiketler ve son commitler |
| `GET /diff` | `base`, `head` (revizyon veya `worktree`) | Sapma ve değişiklikler |
| `GET /export` | `format`, `lang` | Dosya indirmesi |

Hatalar `{ "error": { "key": "error.revision" } }` biçimindedir; sayfa bunları okuyanın dilinde gösterir.

`WS /events`, bir değişiklik analiz edildikten sonra `{ "type": "report", "project": "0" }` gönderir. Olayda yol bilgisi bulunmaz.

## Bileşenler

```text
App
├── TopBar            proje, yardım, dışa aktar, ayarlar, TR / EN
│   ├── AddProject    GitHub adresi
│   └── RemoveProject onay penceresi
├── Welcome           açık proje yokken gösterilir
├── FileTree          arama, katman ve önem filtreleri
├── Overview          bulgular, en riskli dosyalar, teknik ayrıntılar
│   └── MetricStrip   filtre işlevi gören dört sayı
├── GraphView         bir dosyanın çevresi, sembol etkisi, döngüler, merkez dosyalar
├── DiffView          iki revizyon arasındaki sapma
├── ReproView         adımlar, değişkenler, olası hatalar
├── EvidenceDrawer    kaynak satırları, import zinciri, import edenler, risk bileşenleri
├── Tour              tanıtım turu, ilk ziyarette açılır
├── Credit            yapımcı ve iletişim bağlantıları
└── Help              nerede ne var, terimler, turu yeniden başlatır
```

## Filtreleme

`App` tek bir filtre tutar: arama metni, katman, önem ve metrik. `visibleFiles` bunu bir dosya kümesine çevirir. Ağaç, bulgular ve dosya tabloları aynı kümeyi okuduğu için her zaman tutarlıdır. Metrik şeridindeki bir sayıya tıklamak metriği seçer, yeniden tıklamak kaldırır.

## Adları gizleme

1. **Adları gizle**, raporu `redact=paths` ile ister. Eski rapor ekrandan hemen kalkar.
2. Sunucu adları numaralı olanlarla değiştirir: `dir-4/file-9.ts`, `symbol-3`, `VAR-12`. Kısa bir adın özeti sözlükten bulunabileceği için özet yerine numara kullanılır.
3. Raporun tamamında aynı takma adlar geçtiğinden etki analizi çalışmaya devam eder.
4. Kaynak satırları, revizyonlar ve karşılaştırma listeleri kapanır. Takma adlar iki raporda farklıdır; karşılaştırma gerçek adları göstermek zorunda kalırdı.
5. Dışa aktarma da aynı ayarı kullanır.
