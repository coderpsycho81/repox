# Algoritmalar

## Etki

REPOX, hedeften başlayarak import grafiğinde geriye doğru adım adım ilerler.

- Her adımda etkinin 0,6'sı kalır: 0,6, 0,36, 0,22 ve devamı.
- Yalnızca tip importu bunun yarısını taşır; derlemeyi bozabilir ama çalışan programı bozmaz.
- Bir dosyaya aynı uzunlukta birden fazla yol varsa en güçlüsü sayılır.

Sembol için (`dosya#ad`) ilk adıma yalnızca o adı veya modülün tamamını import eden dosyalar girer. Yeniden dışa aktarımlar yeni adlarıyla izlenir. Bir dosya sembolü kullanıyorsa onu import eden her şey etkilenmiş sayılır, çünkü REPOX fonksiyonların içindeki kullanımı izlemez.

## Risk puanı

Puan, 0 ile 100 arasında ağırlıklı bir toplamdır. Rapor her bileşenin kaç puan getirdiğini gösterir.

| Bileşen | Ağırlık | 0 ile 1 arasındaki değer |
| --- | --- | --- |
| Bağlı dosyalar | 0,35 | `log(1 + etkilerin toplamı) / log(1 + 0,6 × (dosya − 1))`, en çok 6 adım |
| Merkezilik | 0,25 | PageRank değerinin projedeki en yüksek değere oranı |
| Commit sıklığı | 0,20 | `log(1 + commit) / log(1 + en yüksek commit)`, birleştirmeler hariç son 1.000 commit |
| Hiçbir test ulaşmıyor | 0,10 | Hiçbir test dosyası doğrudan veya dolaylı import etmiyorsa 1 |
| Import döngüsü | 0,10 | Dosya bir döngünün parçasıysa 1 |

Git geçmişi yoksa commit sıklığı hesaba katılmaz, ağırlığı diğerlerine oranlı dağıtılır. Birden fazla hedef verildiğinde bağlı dosyalar birleşim üzerinden sayılır, diğer bileşenlerde en kötü dosya esas alınır. Puanı 60 ve üzeri olan dosyalar kritik listelenir; test dosyaları bunun dışındadır.

Ağırlıklar bir modelden öğrenilmiş değil, bilinçli bir tercihtir. Tek bir sabitte tutulur: `RISK_WEIGHTS`.

## Döngüler

Birbirini import eden dosya grupları Tarjan algoritmasıyla bulunur. Yalnızca tip importları derlemede kaybolduğu için sayılmaz. Kanıt olarak tek ve kısa bir halka verilir; satır satır izleyebilirsiniz.

## Bağımlılık kuralları

| Kural | Önem | Ne zaman bildirilir |
| --- | --- | --- |
| `deps/lock-missing` | Yüksek | Tanımlı paket kilit dosyasında yoksa |
| `deps/lock-mismatch` | Yüksek veya düşük | Aralıklar farklıysa. Kilitli sürüm bildirimi karşılamıyorsa yüksek |
| `deps/undeclared` | Yüksek veya düşük | Paket import ediliyor ama tanımlı değilse. Yalnızca tipleri alınıyorsa düşük |
| `deps/lock-stale` | Orta | Kilit dosyası artık tanımlı olmayan bir paketi listeliyorsa |
| `deps/unbounded` | Orta | Aralık gelecekteki her ana sürümü kabul ediyorsa |
| `deps/divergent` | Orta | Çalışma alanlarındaki aralıkların tümü birlikte karşılanamıyorsa |
| `deps/multiple-lockfiles` | Orta | Bir klasörde birden fazla JavaScript kilit dosyası varsa |
| `deps/no-lockfile` | Orta | Paketler tanımlı ama kilit dosyası yoksa |
| `deps/non-registry` | Düşük | Paket bir URL'den veya Git deposundan geliyorsa |
| `deps/unused` | Bilgi | Çalışma zamanı bağımlılığı hiçbir importta ve betikte geçmiyorsa |
| `deps/duplicate` | Bilgi | Tanımlı bir paket birden fazla ana sürümle kuruluyorsa |

`deps/undeclared` Python'ı kapsamaz; orada import adı ile paket adı farklı olabilir: `import yaml`, `PyYAML` paketinden gelir.

## Parmak izi

- **Yapı özeti:** Sıralanmış yolların, dışa aktarılan adların ve import çiftlerinin SHA-256 özeti. Fonksiyon gövdesini düzenlemek bunu değiştirmez.
- **İçerik özeti:** Yolların ve dosya içeriklerinin SHA-256 özeti. Satır sonları eşitlenir; Windows ve Linux kopyaları aynı sonucu verir.

Metrikler: dosya, import ve döngü sayısı, en yüksek fan-in, klasör entropisi (kodun klasörlere ne kadar eşit dağıldığı), fan-in yoğunlaşması (Gini katsayısı) ve değişim sıklığı ile fan-in arasındaki sıra korelasyonu.

## Sapma

Sapma iki raporu karşılaştırır ve 0 ile 100 arasındadır.

| Bileşen | Ağırlık | Değer |
| --- | --- | --- |
| Dosyalar | 0,30 | Dosya kümelerinin Jaccard uzaklığı |
| Importlar | 0,35 | Import çiftlerinin Jaccard uzaklığı |
| Bağımlılıklar | 0,15 | `ad@aralık` çiftlerinin Jaccard uzaklığı |
| Döngüler | 0,10 | Döngüdeki dosyaların oranındaki değişim |
| Klasörler | 0,10 | Klasör entropisindeki değişim |

Jaccard uzaklığı `1 − ortak / tümü` demektir. Önce taşınan dosyalar eşleştirilir: ilk olarak içeriği aynı olanlar, sonra adı ve dışa aktarımları aynı olanlar. Böylece bir klasörü taşımak baştan yazım gibi görünmez. Eşleşme ancak iki tarafta da tek aday varsa kabul edilir.
