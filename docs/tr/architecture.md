# Mimari

## Paketler

| Paket | Sorumluluk | Bağlı olduğu paketler |
| --- | --- | --- |
| `i18n` | Tipli Türkçe ve İngilizce metinler, çoğul ve sayı kuralları | yok |
| `core` | Rapor tipleri, dosya erişimi, Git, ayrıştırıcılar, import çözümleme, maskeleme | `i18n` |
| `graph` | Döngüler, merkezilik, etki ve risk puanı | `core`, `i18n` |
| `doctor` | Bildirimler, kilit dosyaları, kurallar, kurulum planı, parmak izi, raporun birleştirilmesi | `core`, `graph`, `i18n` |
| `report` | JSON, Markdown ve HTML çıktıları | `core`, `i18n` |
| `server` | Yerel HTTP ve WebSocket API | yukarıdakilerin tümü |
| `web` | React arayüzü | rapor tipleri, `report`, `i18n` |
| `cli` | `repox` komutu | yukarıdakilerin tümü |

Bağımlılıklar tek yönlüdür. `core` hiçbir zaman `doctor` paketini import etmez; `web` ise `core` paketinden yalnızca tipleri alır.

## Bir analizin izlediği yol

1. `core` bir dosya kaynağı açar: klasör veya commit. Commit, checkout yapılmadan Git'in nesne veritabanından okunur.
2. Dil bağdaştırıcısı her kaynak dosyadan importları, dışa aktarımları ve ortam değişkeni okumalarını çıkarır.
3. Çözümleyici, importları dosyalara veya paketlere bağlar.
4. `graph` döngüleri, merkeziliği ve bağlı dosyaları hesaplar.
5. `doctor` bildirimleri ve kilit dosyalarını okur, kuralları uygular, raporu birleştirir.
6. Kimlik bilgileri, rapor `doctor` paketinden çıkmadan maskelenir.

## Kararlar

### ADR 1: Node.js üzerinde TypeScript

Komut satırı, sunucu ve web arayüzü aynı rapor tiplerini paylaşır; birini bozan şema değişikliği derlemede yakalanır. Bedeli, yerel bir ayrıştırıcıya göre daha düşük ayrıştırma hızıdır.

### ADR 2: Ayrıştırıcı olarak TypeScript 5.9

REPOX, TypeScript derleyicisini yalnızca söz dizimi ağacı üretmek için kullanır. İncelenen projede tip denetimi yapmaz, bu yüzden projenin kurulu olması gerekmez. Sürüm 5.9.3'e sabitlendi, çünkü TypeScript 7'nin ana girişi ayrıştırıcı API'sini artık dışa aktarmıyor.

### ADR 3: Python kurulu olmadan Python

Python bağdaştırıcısı, TypeScript ile yazılmış küçük bir belirteç çözümleyicidir. Metinleri, yorumları, parantezleri ve satır devamlarını tanır, ardından import deyimlerini okur. Böylece REPOX, Python kurulu olmayan makinelerde de çalışır. Tam bir söz dizimi ağacı kurmadığı için fonksiyon çağrılarını çözümleyemez.

### ADR 4: Raporda cümle değil, mesaj anahtarı saklanır

Bulgu `{ key, params }` biçiminde saklanır; dil, gösterim anında uygulanır. Web arayüzünde dil değiştirmek yeni analiz gerektirmez. Farklı dillerde üretilmiş iki rapor da karşılaştırılabilir.

### ADR 5: Veritabanı yok

Rapor tek bir JSON belgesidir. Kaydedilmiş rapor, sonraki karşılaştırmalar için anlık görüntü görevi de görür. Ayrıştırma önbelleği yalnızca `watch` veya `serve` çalışırken bellekte tutulur.

### ADR 6: REPOX planı çalıştırmaz

Windows, macOS ve Linux'ta güvenli bir korumalı alan başlı başına bir projedir; zayıf olanı ise yanlış güven verir. REPOX komutları etkileriyle birlikte listeler ve hiçbirini başlatmadan makineyi denetler.

## Arayüz kararları

- Varsayılan tema açıktır: kırık beyaz yüzey, ince çizgiler, tek bir mavi-yeşil vurgu rengi. Kırmızı ve kehribar önem düzeyi içindir; kırmızı ayrıca grafikte ters yöndeki importları gösterir.
- Metinlerde IBM Plex Sans, yollarda ve sayılarda IBM Plex Mono kullanılır. İkisi de paketle birlikte gelir, sayfa dışarıya istek göndermez.
- Yollar klasör tarafından kısaltılır, dosya adı görünür kalır.
- Grafik, projenin tamamını değil tek bir dosyanın çevresini gösterir; tam grafik birkaç düzine dosyadan sonra okunmaz hâle gelir.
- Önem düzeyi her zaman yazıyla da belirtilir. Renk hiçbir zaman tek işaret değildir.

## Varsayımlar

- Sunucuyu aynı anda tek kişi, kendi bilgisayarında kullanır.
- İncelenen depo kötü niyetli olabilir. REPOX'u çalıştıran kişi değildir.
- Analiz, sunucunun ana iş parçacığında çalışır. Uzun bir analiz sırasında web arayüzü bekler.
