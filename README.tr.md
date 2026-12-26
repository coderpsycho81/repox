<div align="center">

# REPOX

**Bir projenin kodunu anlayın, değişikliğin neyi bozacağını görün, projeyi yeniden ayağa kaldırın.**

[![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-0d5c63)](LICENSE)
![Node.js 22.12+](https://img.shields.io/badge/Node.js-22.12%2B-5fa04e?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178c6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-087ea4?logo=react&logoColor=white)

### [Canlı demoyu deneyin](https://repox-web.vercel.app)

[English](README.md) · **Türkçe**

</div>

![Örnek projenin genel bakışı: dokuz sorun, en riskli dosyalar ve seçilen bulgunun kaynaklandığı satır](docs/images/overview.tr.png)

REPOX, bir kod deposunu okuyup size anlatan ücretsiz ve açık kaynaklı bir araçtır. Terminalde ve yerel bir web sayfasında, Türkçe ve İngilizce çalışır. Analiz kendi bilgisayarınızda yapılır; hesap, bulut servisi veya yapay zekâ gerekmez. REPOX ağa yalnızca bir GitHub projesini indirmesini istediğinizde bağlanır.

## İçindekiler

- [Neden REPOX](#neden-repox)
- [Özellikler](#özellikler)
- [Başlarken](#başlarken)
- [Komut satırı](#komut-satırı)
- [Neleri denetler](#neleri-denetler)
- [Desteklenen diller](#desteklenen-diller)
- [Nasıl çalışır](#nasıl-çalışır)
- [Teknoloji](#teknoloji)
- [Gizlilik ve güvenlik](#gizlilik-ve-güvenlik)
- [Bilinen sınırlar](#bilinen-sınırlar)
- [Yol haritası](#yol-haritası)
- [Katkı](#katkı)
- [Yapımcı](#yapımcı)

## Neden REPOX

Hiç görmediğiniz veya bir yıldır dokunmadığınız bir projeyi açtınız. REPOX ilk soruları yanıtlar:

| Soru | Web sayfasında | Terminalde |
| --- | --- | --- |
| Sorun nerede, hangi dosyaları değiştirmek riskli? | Genel bakış | `repox analyze` |
| Bu dosyayı veya fonksiyonu değiştirirsem ne bozulabilir? | Neyi etkiler? | `repox impact src/db/client.ts#query` |
| Son sürümden bu yana yapı ne kadar değişti? | Ne değişti? | `repox fingerprint diff v1.0.0 HEAD` |
| Projeyi nasıl kurar, derler ve test ederim? | Nasıl kurulur? | `repox repro --verify` |

Her bulgunun yanında dosya, çoğunlukla satır ve gerekçe bulunur; doğruluğunu kendiniz kontrol edebilirsiniz. Aynı girdi her zaman aynı raporu verir.

## Özellikler

### Değişikliğin neyi etkilediğini görün

![money.ts dosyasına bağlı dosyalar: grafik ve her importun satırını gösteren liste](docs/images/impact.tr.png)

- Bir dosya seçin; ona doğrudan veya başka dosyalar üzerinden bağlı her şeyi görün.
- Sonucu tek bir fonksiyona veya sınıfa daraltın.
- Risk puanının nasıl oluştuğunu okuyun: bağlı dosyalar, merkezilik, commit sıklığı, eksik testler ve import döngüleri.

### Sürümleri karşılaştırın

![Örnek projenin iki sürümü: eklenen bir dosya, taşınan bir dosya ve yeni importlar](docs/images/changes.tr.png)

- Commitleri, etiketleri ve dalları karşılaştırın. Terminalde iki ayrı klasörü de karşılaştırabilirsiniz.
- Eklenen, silinen, taşınan ve düzenlenen dosyaları, import ve paket değişikliklerini görün.
- Yapının ne kadar değiştiğini 0 ile 100 arasında tek bir sayı gösterir.

### Projeyi yeniden kurun

![Sıralı kurulum adımları: her birinde komut, etkisi ve bilginin alındığı dosya](docs/images/setup.tr.png)

- Projenin kendi dosyalarından çıkarılan komutları sırayla alın. Her birinin yanında **Kopyala** düğmesi vardır.
- Kodun hangi ortam değişkenlerini okuduğunu ve hangilerinin belgelenmediğini görün.
- REPOX komutları ve ne yaptıklarını listeler, hiçbirini çalıştırmaz.

### Bir dakikada öğrenin

![Bulgu listesini gösteren tanıtım turu](docs/images/tour.tr.png)

İlk girişte kısa bir tur açılır ve neyin nerede olduğunu gösterir. **Yardım** düğmesi turu yeniden başlatır, terimleri sade dille açıklar.

### Her ekrana uyar

<img src="docs/images/phone.tr.png" alt="Telefon genişliğinde, koyu temada genel bakış" width="260">

Sayfa dar pencerelere uyum sağlar, açık ve koyu teması vardır, klavyeyle kullanılabilir.

### Paylaşılabilir raporlar

Raporu JSON, Markdown veya tek bir HTML dosyası olarak, iki dilden birinde dışa aktarın. Proje özelse önce adları gizleyin; dosya, sembol ve değişken adlarının yerini numaralı adlar alır.

## Başlarken

Önce göz atmak isterseniz [canlı demoyu](https://repox-web.vercel.app) açın. Örnek bir projeyi gösterir, kurulum istemez. Kendi projelerinizi incelemek için REPOX'u kurun.

REPOX henüz npm'de yayımlanmadı, bu yüzden bir kez kaynaktan derlemeniz gerekir. [Node.js](https://nodejs.org) 22.12 veya üstü ile [Git](https://git-scm.com) kurulu olmalıdır.

```sh
git clone https://github.com/coderpsycho81/repox.git
cd repox
npm install
npm run build
node packages/cli/dist/main.js serve
```

Ardından <http://localhost:4173> adresini açın, herkese açık bir GitHub projesinin adresini yapıştırın ve **Ekle** düğmesine basın.

Bilgisayarınızdaki bir klasörü açmak için REPOX'u klasörün yoluyla başlatın:

```sh
node packages/cli/dist/main.js serve proje/yolu
```

Sunucuyu <kbd>Ctrl</kbd> + <kbd>C</kbd> ile durdurun. İndirdiği kopyalar silinir.

## Komut satırı

Örneklerde `node packages/cli/dist/main.js` yerine kısaca `repox` yazıyoruz.

```sh
repox analyze .                              # bulgular ve en riskli dosyalar
repox impact src/shared/money.ts             # bir dosyaya bağlı her şey
repox impact --since main                    # bu daldaki commitlerin etkisi
repox repro . --verify                       # kurulum adımları ve bu bilgisayardaki kontroller
repox fingerprint diff ../asil ../fork       # iki klasörü karşılaştırır
repox watch .                                # dosyalar değiştikçe etkiyi yazar
repox serve https://github.com/sahip/proje   # GitHub projesini web sayfasında açar
repox export . -f html -o rapor.html         # tek dosya, içinde betik yok
```

`test/fixtures/storefront` altındaki örnek projenin çıktısından bir bölüm:

```text
Yüksek  zod: bildirim ^4.0.0 istiyor, kilit dosyası ^3.23.0 için yazılmış
    package.json:15  zod ^4.0.0 tanımı
    package-lock.json:31  zod için kilit kaydı
Orta  2 dosyayı kapsayan import döngüsü
    src/db/client.ts:2  src/db/retry.ts dosyasını import ediyor
    src/db/retry.ts:1  src/db/client.ts dosyasını import ediyor
```

CI ortamında `repox analyze . --fail-on high`, bu düzeyde bir bulgu varsa 1 koduyla çıkar. REPOX sisteminizin dilini kullanır; `--lang tr` veya `--lang en` ile değiştirebilirsiniz. Tüm seçenekler [CLI rehberinde](docs/tr/cli.md).

## Neleri denetler

| Alan | Örnekler |
| --- | --- |
| Bağımlılıklar | Bildirimle uyuşmayan kilit dosyası, import edilen ama tanımlanmayan paketler, çelişen sürümler, eksik veya birden fazla kilit dosyası |
| Mimari | Import döngüleri, hiçbir dosyaya ulaşmayan importlar, projenin bölümleri arasında çiğnenen kurallar |
| Kurulum | Belgelenmemiş ortam değişkenleri, belirtilmemiş Node.js sürümü, ayrıştırılamayan dosyalar |
| Güvenlik | Kimlik bilgisine benzeyen metinler, Git'in yok saymadığı ortam dosyaları, kurulumda çalışan betikler |

Projenize özel kurallar ekleyebilirsiniz. Bu kural, arayüzün veritabanına doğrudan erişmesini engeller:

```yaml
version: 1
rules:
  - id: ui-without-db
    severity: high
    from: src/ui/**
    disallow: src/db/**
    reason:
      tr: Arayüz veriye API katmanı üzerinden erişir.
```

Dosyayı `.repox/rules.yaml` adıyla kaydedin. Biçimin ayrıntıları [CLI rehberinde](docs/tr/cli.md).

## Desteklenen diller

| Ekosistem | Import grafiği | Tanımlı bağımlılıklar | Kilit dosyası denetimi |
| --- | --- | --- | --- |
| TypeScript, JavaScript | Var, söz dizimi ağacından | `package.json` | npm (sürüm 2 ve 3), pnpm, Yarn |
| Python | Var, belirteç çözümleyiciden | `pyproject.toml`, `requirements.txt` | Poetry, uv |
| Rust | Yok | `Cargo.toml` | `Cargo.lock` |
| Go | Yok | `go.mod` | Yok |

## Nasıl çalışır

```mermaid
flowchart LR
  source[Klasör veya commit] --> core[core<br>dosyalar, ayrıştırıcılar]
  core --> graph1[graph<br>döngüler ve etki]
  graph1 --> doctor[doctor<br>kurallar, plan, parmak izi]
  doctor --> report[(Rapor)]
  report --> cli[Terminal]
  report --> server[Yerel sunucu] --> web[Web sayfası]
  report --> files[JSON, Markdown, HTML]
```

Terminal, web sayfası ve dışa aktarılan dosyalar aynı raporu okur; bu yüzden birbiriyle çelişemez. Önce [Mimari](docs/tr/architecture.md) sayfasına, sonra [Rapor biçimi](docs/tr/report.md), [Algoritmalar](docs/tr/algorithms.md) ve [Web ve API](docs/tr/api.md) sayfalarına bakın.

## Teknoloji

| Bölüm | Kullanılanlar |
| --- | --- |
| Analiz | TypeScript, ayrıştırıcı olarak TypeScript derleyicisi |
| Sunucu | Node.js HTTP sunucusu, canlı güncelleme için `ws` |
| Web sayfası | React, Vite, sade CSS, IBM Plex yazı tipleri |
| Testler | Vitest |

```text
packages/core     Dosyalar, Git, ayrıştırıcılar ve rapor tipleri
packages/graph    Import grafiği, döngüler ve değişiklik etkisi
packages/doctor   Bağımlılık kuralları, kurulum planı ve parmak izi
packages/report   JSON, Markdown ve HTML çıktıları
packages/i18n     Türkçe ve İngilizce metinler
packages/server   Yerel HTTP ve WebSocket API
packages/web      Web sayfası
packages/cli      repox komutu
docs              Türkçe ve İngilizce rehberler
```

## Gizlilik ve güvenlik

- **Kodunuz sizde kalır.** Raporlar kendi bilgisayarınızda hazırlanır, kullanım takibi yoktur.
- **Projeden hiçbir şey çalıştırılmaz.** REPOX dosyaları ve Git geçmişini okur. `--verify` yalnızca araçları, sürümleri ve değişken adlarını denetler.
- **Web sayfası yereldir.** Sunucu yalnızca bu bilgisayardan gelen bağlantıları kabul eder, başka web sitelerinden gelen istekleri reddeder.
- **Kimlik bilgileri maskelenir.** Anahtara veya parolaya benzeyen değerler her raporda gizlenir.

Ayrıntılar [Güvenlik, performans ve testler](docs/tr/quality.md) sayfasında. Güvenlik açığı bildirmek için [SECURITY.md](SECURITY.md) dosyasına bakın.

## Bilinen sınırlar

- **Web sayfasından yalnızca herkese açık GitHub projeleri eklenir.** Özel projeleri klasör olarak açın.
- **Çalışma anında oluşan importlar,** örneğin `import(ad)`, çözülmez.
- **Vue ve Svelte bileşenleri** listelenir ama ayrıştırılmaz.
- **Katmanlar** klasör ve dosya adlarından tahmin edilir.
- **Risk puanı, dosyaları inceleme önceliğine göre sıralar.** Hata olasılığı değildir.

## Yol haritası

Tarih vermeden, sonrası için düşünülenler:

- [ ] npm üzerinden kurulum
- [ ] Go ve Rust için import grafiği
- [ ] Vue ve Svelte bileşenleri
- [ ] Büyük depolarda daha hızlı ilk analiz

## Katkı

Hata bildirimleri, fikirler, çeviriler ve kod katkıları memnuniyetle karşılanır. Kurulum, denetimler ve yeni dil ya da kural ekleme adımları [CONTRIBUTING.md](CONTRIBUTING.md) dosyasında (İngilizce).

## Yapımcı

**coderpsycho** tarafından geliştirildi: [GitHub](https://github.com/coderpsycho81) · [LinkedIn](https://www.linkedin.com/in/coderpsycho/)

## Lisans

[MIT](LICENSE)
