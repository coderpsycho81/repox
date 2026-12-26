# Rapor biçimi

Tipler [`packages/core/src/schema.ts`](../../packages/core/src/schema.ts) dosyasındadır. Bir alan kaldırıldığında veya anlamı değiştiğinde `schemaVersion` değişir.

## Kanıt

```ts
interface Evidence {
  file: string;        // projeye göreli yol, düz eğik çizgiyle
  line?: number;       // 1'den başlar; kanıt dosyanın kendisiyse yazılmaz
  reason: MessageRef;  // { key, params }
}
type EvidenceList = [Evidence, ...Evidence[]];
```

`EvidenceList` boş olamaz; kanıtsız bulgu derlenmez.

## Üst düzey alanlar

| Alan | İçerik |
| --- | --- |
| `project` | Klasör adı ve kaynak: çalışma kopyası veya revizyon, commit, geçmişin olup olmadığı |
| `redaction` | `secrets` veya `paths` |
| `files` | Listelenen tüm dosyalar |
| `dna` | Diller, giriş noktaları, çalışma ortamı gereksinimleri, yapılandırma dosyaları, katmanlar |
| `modules` | Ayrıştırılan her dosya: katman, dışa aktarımlar, fan-in, fan-out, merkezilik, değişim sıklığı, risk |
| `graph` | Satırı ve türüyle importlar, import döngüleri |
| `dependencies` | Aralığı ve kilitli sürümüyle tanımlı paketler, en çok gereksinilen paketler |
| `findings` | Kural, önem, başlık ve kanıt |
| `reproduction` | Etkileriyle birlikte adımlar, ortam değişkenleri, olası hatalar |
| `fingerprint` | Yapı özeti, içerik özeti ve metrikler |
| `coverage` | Nelerin, neden atlandığı |

Raporda zaman damgası ve mutlak yol bulunmaz. İkisi de aynı girdinin farklı rapor vermesine yol açar; mutlak yol ayrıca kullanıcı adını açığa çıkarabilir.

## Örnek bulgu

```json
{
  "ruleId": "deps/lock-mismatch",
  "category": "dependency",
  "severity": "high",
  "title": {
    "key": "finding.lockMismatch",
    "params": { "package": "zod", "range": "^4.0.0", "locked": "^3.23.0" }
  },
  "evidence": [
    { "file": "package.json", "line": 15, "reason": { "key": "evidence.declares", "params": { "package": "zod", "range": "^4.0.0" } } },
    { "file": "package-lock.json", "line": 31, "reason": { "key": "evidence.lockfile", "params": { "package": "zod" } } }
  ]
}
```

Her bulgunun ayrıca kuraldan, parametrelerden ve ilk dosyadan türetilen bir `id` değeri vardır. Satır numarası hesaba katılmaz; bulgunun üstünde yapılan bir düzenleme `id` değerini değiştirmez. JSON çıktısı her `key` alanının yanına seçili dilde bir `text` alanı ekler.

## Metin sözlüğü

```ts
// en.ts
'finding.cycle': 'Import cycle across {count} {count|file|files}',
// tr.ts
'finding.cycle': '{count} dosyayı kapsayan import döngüsü',
```

- `{name}` bir değer yerleştirir. Sayılar dile göre biçimlenir: `1,200` veya `1.200`.
- `{count|file|files}` dilin çoğul kuralına göre biçim seçer.
- `tr.ts`, `Record<MessageKey, string>` tipindedir; eksik çeviri derlemeyi durdurur.
- Derleyici, parametre adlarını İngilizce metinden okur. `count` verilmeyen `t('finding.cycle')` derlenmez.
- Kullanıcının yazdığı metinler çeviri taşıyabilir: `{why}`, Türkçede varsa `why_tr` değerini kullanır.
