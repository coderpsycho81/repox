[English](README.md) | [Türkçe](README.tr.md)

# REPOX

REPOX bir kod deposunu okur; projenin nasıl kurulduğunu, bir değişikliğin neyi bozabileceğini ve projenin sıfırdan nasıl ayağa kaldırılacağını gösterir. Terminalde veya yerel bir web sayfasında, kendi bilgisayarınızda çalışır. Yapay zekâ servisi kullanmaz, çevrimdışı çalışır. Ağa yalnızca bir GitHub projesini indirmesini istediğinizde bağlanır.

Her bulgunun yanında dosya, çoğunlukla satır ve gerekçe bulunur. Aynı girdi her zaman aynı raporu verir.

## Hangi soruları yanıtlar

| Soru | Komut |
| --- | --- |
| Hangi dosyaları değiştirmek riskli, şu an ne bozuk? | `repox analyze` |
| Bu dosyayı veya fonksiyonu değiştirirsem ne bozulabilir? | `repox impact src/db/client.ts#query` |
| Bu projeyi nasıl kurar, derler ve test ederim? | `repox repro --verify` |
| Son sürümden bu yana yapı ne kadar değişti? | `repox fingerprint diff v1.0.0 HEAD` |

## Kurulum

REPOX henüz npm'de yayımlanmadı; kaynaktan derlemeniz gerekir. Node.js 22.12 veya üstü yeterlidir. Geçmiş ve revizyon özellikleri için Git de gerekir.

```sh
git clone https://github.com/coderpsycho81/repox.git
cd repox
npm install
npm run build
node packages/cli/dist/main.js analyze proje/yolu
```

Aşağıdaki örneklerde `node packages/cli/dist/main.js` yerine kısaca `repox` yazıyoruz.

## Kullanım

```sh
repox analyze .                              # bulgular ve en riskli dosyalar
repox impact src/shared/money.ts             # bir dosyaya bağlı her şey
repox impact --since main                    # bu daldaki commitlerin etkisi
repox repro . --verify                       # kurulum adımları ve bu bilgisayardaki kontroller
repox fingerprint diff ../asil ../fork       # iki klasörü karşılaştırır
repox watch .                                # dosyalar değiştikçe etkiyi yazar
repox serve                                  # web arayüzünü başlatır
repox serve .                                # bulunduğunuz klasörle açar
repox serve https://github.com/sahip/proje   # bir GitHub projesiyle açar
repox export . -f html -o rapor.html         # tek dosya, içinde betik yok
```

Web arayüzündeki **Proje ekle** düğmesi, herkese açık bir GitHub deposunu adresinden açar. Ayrıca bir şey kurmanız veya klonlamanız gerekmez. İlk girişte kısa bir tanıtım turu açılır; **Yardım** düğmesiyle yeniden izleyebilirsiniz.

`test/fixtures/storefront` altındaki örnek projenin çıktısından bir bölüm:

```text
Yüksek  zod: bildirim ^4.0.0 istiyor, kilit dosyası ^3.23.0 için yazılmış
    package.json:15  zod ^4.0.0 tanımı
    package-lock.json:31  zod için kilit kaydı
Orta  2 dosyayı kapsayan import döngüsü
    src/db/client.ts:2  src/db/retry.ts dosyasını import ediyor
    src/db/retry.ts:1  src/db/client.ts dosyasını import ediyor
```

CI ortamında `repox analyze . --fail-on high`, bu düzeyde bir bulgu varsa 1 koduyla çıkar. Tüm seçenekler [CLI rehberinde](docs/tr/cli.md).

Terminal ve web arayüzü Türkçe ve İngilizce çalışır. REPOX sistemin veya tarayıcının dilini kullanır; `--lang` seçeneğiyle ya da TR / EN düğmesiyle değiştirebilirsiniz.

## Neleri destekler

| Ekosistem | Import grafiği | Tanımlı bağımlılıklar | Kilit dosyası denetimi |
| --- | --- | --- | --- |
| TypeScript, JavaScript | Var, söz dizimi ağacından | `package.json` | npm (sürüm 2 ve 3), pnpm, Yarn |
| Python | Var, belirteç çözümleyiciden | `pyproject.toml`, `requirements.txt` | Poetry, uv |
| Rust | Yok | `Cargo.toml` | `Cargo.lock` |
| Go | Yok | `go.mod` | Yok |

Bilinen sınırlar:

- `import(ad)` gibi çalışma anında oluşan importlar çözülmez.
- Vue ve Svelte tek dosya bileşenleri listelenir ama ayrıştırılmaz.
- Katmanlar klasör ve dosya adlarından tahmin edilir.
- Risk puanı, dosyaları inceleme önceliğine göre sıralar. Hata olasılığı değildir.

## Nasıl çalışır

```text
klasör veya commit -> core (dosyalar, ayrıştırıcılar) -> graph (döngü, etki) -> doctor (kurallar, plan, parmak izi) -> rapor
                                                                                                                    |-> cli
                                                                                                                    |-> server -> web
```

Komut satırı, dışa aktarılan dosyalar ve web arayüzü aynı raporu okur; bu yüzden birbiriyle çelişemez. Önce [Mimari](docs/tr/architecture.md) sayfasına, sonra [Rapor biçimi](docs/tr/report.md), [Algoritmalar](docs/tr/algorithms.md) ve [Web ve API](docs/tr/api.md) sayfalarına bakın.

## Güvenlik ve gizlilik

- REPOX, incelediği projenin betiklerini asla çalıştırmaz. `repro` komutları yalnızca listeler; `--verify` araçları, sürümleri ve değişken adlarını denetler.
- Web sunucusu yalnızca bu bilgisayardan gelen bağlantıları kabul eder, başka web sitelerinden gelen istekleri reddeder.
- Kimlik bilgisine benzeyen değerler her raporda maskelenir. `--redact paths` dosya, sembol ve değişken adlarını da değiştirir. Herkese açık paket adları ve sürüm numaraları kalır.

Ayrıntılar [Güvenlik, performans ve testler](docs/tr/quality.md) sayfasında. Güvenlik açığı bildirmek için [SECURITY.md](SECURITY.md) dosyasına bakın.

## Katkı

Kurulum, denetimler ve yeni dil ya da kural ekleme adımları [CONTRIBUTING.md](CONTRIBUTING.md) dosyasında (İngilizce).

## Lisans

[MIT](LICENSE)
