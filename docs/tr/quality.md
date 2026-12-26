# Güvenlik, performans ve testler

## Güvenlik

İncelenen depoya güvenilmez.

| Risk | Koruma |
| --- | --- |
| Git, deponun yapılandırmasında adı geçen bir programı çalıştırır | Dosya sistemi izleyicisi, kancalar, imza denetimi ve sonradan indirme kapalıdır. Çalışma kopyasına filtre uygulayan komutlar kullanılmaz |
| Bir yol veya bağlantı proje dışına çıkar | Yollar gerçek konumlarına çözülür ve kökün içinde kalmak zorundadır. Bağlantılar atlanır |
| Revizyon değeri Git seçeneği gibi okunur | `-` ile başlayan değerler reddedilir, `--end-of-options` kullanılır |
| Başka bir web sitesi yerel sunucuyu çağırır | `Host`, `Origin` ve `Sec-Fetch-Site` denetimleri; CORS başlığı yok |
| İndirilen proje bir şey çalıştırır | Yalnızca HTTPS üzerinden `github.com` kabul edilir. Dosyalar diske açılmaz; alt modüller, kancalar ve kayıtlı kimlik bilgileri kullanılmaz |
| Başka bir bilgisayar bağlanır | Sunucu yalnızca `127.0.0.1` adresini dinler |
| Depodaki metin betik olarak çalışır | Çıktılarda tüm metin kaçışlanır ve betik bulunmaz. Hem sayfa hem HTML çıktısı içerik güvenliği politikası taşır |
| Dosya adlarında veya betiklerde terminal denetim kodları | Görünür metin olarak yazılır |
| Kimlik bilgileri rapora sızar | Bilinen biçimler maskelenir. `.env`, anahtar dosyaları ve `.npmrc` hiçbir zaman gösterilmez. `.env` dosyasını yalnızca `--verify` açar ve yalnızca adları tutar |

Maskeleme bilinen biçimleri tanır. Ayırt edici bir biçimi olmayan parola gözden kaçabilir; raporu paylaşmadan önce okuyun.

## Sınırlar

| Sınır | Değer |
| --- | --- |
| Dosya sayısı | 50.000 |
| Kaynak dosya boyutu | 1 MB |
| Kilit dosyası boyutu | 32 MB |
| Değişim sıklığı için okunan commit | 1.000 |
| Tek bir Git komutu | 60 saniye |
| Sunucu belleğinde tutulan commit | 6 |

Atlanan dosyalar, nedeniyle birlikte raporda yer alır.

## Performans

`node scripts/measure.mjs 5000`, 5.000 dosyalı ve yaklaşık 20.000 importlu bir proje üretip iki kez analiz eder. Geliştirmede kullanılan Windows 10 bilgisayarda, Node.js 26 ile ilk çalıştırma 9,7 saniye, ikincisi 5,3 saniye sürdü; bellek kullanımı yaklaşık 280 MB oldu. Aynı anda başka bir ölçüm de çalışıyordu ve üretilen kod gerçek koddan daha basittir. Bu sayılara güvenmeden önce betiği kendi makinenizde çalıştırın.

Ayrıştırma içeriğe göre önbelleğe alınır; `watch` ve `serve` yalnızca değişen dosyaları ayrıştırır. Dosya okuma, bağlama ve puanlama her seferinde baştan yapılır. Büyük depolar için sıradaki adım, analizi ayrı bir iş parçacığına taşımaktır.

## Testler

| Tür | Neyi korur |
| --- | --- |
| Referans rapor | Örnek projenin bulguları, importları ve puanları |
| Tekrarlanabilirlik | İki çalıştırma bayt düzeyinde aynı raporu verir |
| Kanıt | Gösterilen her dosya ve satır gerçekten vardır |
| Çeviriler | Anahtarlar ve yer tutucular aynıdır, boş veya çevrilmemiş metin yoktur |
| Maskeleme | Örnek projedeki hiçbir ad, adları gizlenmiş çıktılarda geçmez |
| Kötü niyetli depo | Git yapılandırmasında adı geçen programlar çalışmaz |
| Sunucu | Host, kaynak, dizin dışına çıkma ve kimlik bilgisi dosyaları |
| Komut satırı | Derlenmiş program ve çıkış kodları |
| Dokümantasyon | Türkçe ve İngilizce sayfaların yapısı aynıdır, bağlantılar çalışır |
