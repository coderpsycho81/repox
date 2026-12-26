# Komut satırı

Seçenek listesi için `repox --help` çalıştırın. Metin çıktısı sistem dilini izler; `--lang en`, `--lang tr` veya `REPOX_LANG` değişkeni bunu değiştirir.

## analyze

```sh
repox analyze [yol] [--rev <revizyon>] [--rules <dosya>] [--fail-on <düzey>] [--json]
```

Bulguları ve en riskli dosyaları yazar. `--rev v1.0.0` bir commit, etiket veya dalı çalışma kopyanıza dokunmadan analiz eder.

## impact

```sh
repox impact src/db/client.ts
repox impact src/db/client.ts#query
repox impact --since main
```

Etkilenen dosyaları, her birini bağlayan importu ve aralarındaki testleri listeler. Proje klasöründe çalıştırın veya `-C <klasör>` verin. `--since` iki commiti karşılaştırır; commit edilmemiş değişiklikler dahil değildir.

## repro

```sh
repox repro [yol] [--verify]
```

Projeyi kurma, derleme, test etme ve başlatma adımlarını etkileriyle birlikte listeler. `--verify` araçların `PATH` üzerinde olduğunu, Node.js sürümünün uyduğunu ve değişkenlerin tanımlı olduğunu denetler. Komutların hiçbirini başlatmaz, `.env` dosyasından yalnızca adları okur.

## fingerprint

```sh
repox fingerprint [yol]
repox fingerprint diff <temel> <yeni> [--fail-above <n>]
```

`diff` komutunun iki tarafı da revizyon, klasör veya `repox export` ile kaydedilmiş rapor olabilir. Bir klasör ile bir dalın adı aynıysa dal için `rev:ad` yazın.

## watch

```sh
repox watch [yol]
```

Kaydettiğiniz dosyaların etkisini yazar. Yalnızca değişen dosyalar yeniden ayrıştırılır.

## serve

```sh
repox serve [yol veya GitHub adresi]... [--port <port>]
```

Web arayüzünü başlatır ve adresini yazar. Proje vermezseniz GitHub adresi soran bir sayfayla açılır. `repox web` aynı işi yapar.

GitHub projesi, geçmişiyle birlikte geçici bir klasöre indirilir. Projeyi kaldırdığınızda veya sunucuyu Ctrl+C ile durdurduğunuzda bu klasör silinir. Kendi klasörünüzü kaldırmak onu yalnızca listeden çıkarır. Herkese açık depolarda çalışır ve Git gerektirir.

## export

```sh
repox export [yol] -f json|markdown|html [-o <dosya>] [--redact paths] [--force]
```

`-o` verilmezse rapor standart çıktıya yazılır. Var olan dosyanın üzerine yalnızca `--force` ile yazılır.

## Çıkış kodları

| Kod | Anlamı |
| --- | --- |
| 0 | Tamamlandı |
| 1 | Bir sınır aşıldı: `--fail-on`, `--fail-above` veya başarısız bir `--verify` denetimi |
| 2 | Komut çalıştırılamadı |

## Kural paketleri

Kural paketi, projenin bölümleri arasındaki istenmeyen importları yasaklar. REPOX projedeki `.repox/rules.yaml`, `.repox/rules.yml` veya `.repox/rules.json` dosyasını ve `--rules` ile verilen dosyaları okur.

```yaml
version: 1
rules:
  - id: ui-without-db
    severity: high
    from: src/ui/**
    disallow: src/db/**
    allow: src/db/types.ts
    reason:
      en: The interface reads data through the API layer.
      tr: Arayüz veriye API katmanı üzerinden erişir.
```

| Alan | Anlamı |
| --- | --- |
| `id` | Tireyle ayrılmış küçük harfli sözcükler |
| `severity` | `high`, `medium` (varsayılan), `low` veya `info` |
| `from`, `disallow`, `allow` | Tek bir glob veya liste. `**` klasörleri aşar, `*` ve `?` aşmaz |
| `includeTypes` | `true` ise kural yalnızca tip importlarına da uygulanır |
| `reason` | Tek metin veya her dil için ayrı metin |

Kural paketleri yalnızca veridir. Kod içeremez, başka dosya yükleyemez.
