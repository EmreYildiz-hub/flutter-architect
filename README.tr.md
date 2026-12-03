# Flutter Architect

> **Flutter mimarinizi kendi yolunuzla kurun.**

[![CI](https://github.com/EmreYildiz-hub/flutter-architect/actions/workflows/ci.yml/badge.svg)](https://github.com/EmreYildiz-hub/flutter-architect/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Flutter Architect, bir Flutter uygulamasının mimarisini (state management, dependency injection, veri
katmanı, network, routing, modeller, depolama, tema) kuran ve ardından bu mimariye uygun feature, Cubit,
Bloc, servis, model, widget ve sayfa üreten bir Visual Studio Code eklentisidir. Her teknolojiyi siz
seçersiniz; seçmediğiniz hiçbir şey üretilmez ve mevcut dosyalarınız onayınız olmadan değiştirilmez.

![Panel genel bakış](media/screenshots/overview-tr.png)

| | |
|---|---|
| ![Mimari Sihirbazı özeti](media/screenshots/summary.png) | ![Feature üreticisi](media/screenshots/features.png) |
| ![Proje Analizi](media/screenshots/analysis.png) | ![Templates](media/screenshots/templates.png) |

🇬🇧 **English documentation:** [README.md](README.md)

- [Kurulum](#kurulum)
- [Hızlı başlangıç](#hızlı-başlangıç)
- [Diller](#diller)
- [Mimari Sihirbazı: her seçenek ve ne oluşturduğu](#mimari-sihirbazı)
- [Klasör yapıları](#klasör-yapıları)
- [Üreticiler](#üreticiler)
- [Proje Analizi](#proje-analizi)
- [Özel şablonlar](#özel-şablonlar)
- [Güvenlik: önizleme, deneme, geri alma](#güvenlik)
- [Komutlar ve ayarlar](#komutlar-ve-ayarlar)
- [Sık sorulanlar](#sık-sorulanlar)

---

## Kurulum

**Marketplace'ten**

1. VS Code → Eklentiler (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. **Flutter Architect** aratın ve **Install**'a tıklayın.

**`.vsix` dosyasından**

```bash
code --install-extension flutter-architect-<sürüm>.vsix
```

veya Eklentiler görünümü → `…` menüsü → **Install from VSIX…**

**Gereksinimler:** VS Code 1.95+, Flutter SDK (Dart eklentisinin `dart.flutterSdkPath` ayarı, `FLUTTER_ROOT`
veya `PATH` üzerinden bulunur). Kod üretimi çevrimdışı çalışır; paket ekleme `flutter pub add` çalıştırdığı
için internet gerektirir.

## Hızlı başlangıç

1. Bir Flutter projesi açın veya panelden oluşturun (**Yeni Flutter projesi oluştur**).
2. **Flutter Architect: Paneli Aç** komutunu çalıştırın (`Ctrl/Cmd+Shift+P`) veya aktivite çubuğundaki katman simgesine tıklayın.
3. **Mimari** → **Mimari Sihirbazını Başlat** → seçimlerinizi yapın → **Özet**.
4. Dosyaları inceleyin, mevcut olanları karşılaştırın, isterseniz **Deneme raporu (dry run)** alın, sonra **Mimariyi oluştur**.
5. **Feature'lar** → `products` yazın → **Önizle** → **Dosyaları oluştur**.
6. `flutter analyze` çalıştırın — üretilen kod analyzer uyarısı vermez.

## Diller

| Ne | Dil |
|---|---|
| Panel, mesajlar, komut başlıkları | İngilizce veya Türkçe |
| Üretilen Dart kodu (sınıf adları, yorumlar, arayüz metinleri) | Her zaman İngilizce |
| Sizin yazdığınız adlar (feature, model, alan adları) | Herhangi bir dil — geçerli Dart adlarına çevrilir |

**Arayüz dilini değiştirme:** panel → **Ayarlar** → *Arayüz dili* veya VS Code ayarları →
`flutterArchitect.language`:

- `auto` (varsayılan) — VS Code görüntüleme dilini takip eder (*Configure Display Language*)
- `en` — English
- `tr` — Türkçe

Komut Paleti'ndeki komut başlıkları VS Code'un görüntüleme dilini takip eder.

**Türkçe ve diğer dillerdeki adlar** merkezi Naming Generator ile dönüştürülür:

| Yazdığınız | Klasör / dosya | Sınıf |
|---|---|---|
| `products` | `features/products/` · `product_cubit.dart` | `ProductCubit` |
| `Order Items` | `features/order_items/` · `order_item_model.dart` | `OrderItemModel` |
| `Ürün Kategorileri` | `features/urun_kategorileri/` | `UrunKategorileriCubit` |
| `created_at` (alan) | — | alan `createdAt`, JSON anahtarı `created_at` |

Türkçe karakterler dönüştürülür (ç→c, ğ→g, ı→i, ö→o, ş→s, ü→u). İngilizce çoğullar tekile çevrilir
(`products → Product`, `categories → Category`); diğer dillerdeki kelimeler yazıldığı gibi kalır.

## Mimari Sihirbazı

Sihirbaz dokuz soru sorar. Her cevap hangi dosyaların oluşturulacağını — ve hangilerinin **oluşturulmayacağını** — belirler.
Seçimler `.flutter_architect/config.json` dosyasına kaydedilir ve sonraki tüm üreticiler bunu kullanır.

| Adım | Seçenek | Oluşturulanlar |
|---|---|---|
| **Mimari** | Pragmatik Feature-First *(varsayılan)* | `features/<ad>/data` + `presentation`, tam `shared/` |
| | Clean Architecture | `domain/` (entity, repository arayüzü, use case) ve `core/usecases/usecase.dart` eklenir |
| | Feature-First | düz feature klasörleri (`models/`, `services/`, `pages/` …), sade `shared/` |
| | Özel | opsiyonel klasörleri (`core/extensions`, `shared/*`) siz seçersiniz |
| **State management** | Cubit | `xxx_cubit.dart` + `xxx_state.dart`, `AppBlocObserver` |
| | Bloc | `xxx_bloc.dart` + `xxx_event.dart` + `xxx_state.dart` |
| | İkisi de | her feature için Cubit veya Bloc seçilir (feature override olarak kaydedilir) |
| | Yok | state dosyası yok; sayfalar veriyi `FutureBuilder` / Riverpod `FutureProvider` ile yükler |
| **Dependency injection** | GetIt | `core/di/injection.dart` (`sl`), feature'lar otomatik kaydedilir |
| | GetIt + Injectable | `injection.dart` + `app_module.dart`, `@injectable` annotation'ları, build_runner |
| | Riverpod | `core/di/providers.dart`, `ProviderScope`; feature başına `xxx_providers.dart`; **GetIt yok** |
| | Provider | `core/di/app_providers.dart`, `MultiProvider`; **GetIt yok** |
| | Manuel | açıkça aktarılan `core/di/app_dependencies.dart`; **service locator yok** |
| **Veri erişimi** | Service + IService *(varsayılan)* | `i_xxx_service.dart` + `xxx_service.dart` |
| | Repository + DataSource | `i_xxx_remote_data_source.dart`, `xxx_remote_data_source.dart`, `i_xxx_repository.dart`, `xxx_repository.dart` |
| | Service + Repository | servis dosyaları + servisi saran repository dosyaları |
| | Özel | veri dosyası üretilmez |
| **Network** | Dio | `core/network/network_manager.dart` + `network_interceptor.dart`, hatalar `NetworkException`'a çevrilir |
| | HTTP | `package:http` üzerinde zaman aşımlı `core/network/network_manager.dart` |
| | Özel | yalnızca `core/network/network_client.dart` arayüzü |
| | Yok | network dosyası yok; feature veri kaynakları bellek içi çalışır |
| **Routing** | GoRouter | `core/routing/app_router.dart` + `route_paths.dart` |
| | AutoRoute | `app_router.dart` (`@AutoRouterConfig`), build_runner |
| | Navigator 1.0 | `onGenerateRoute` tablosu |
| | Navigator 2.0 | `RouterDelegate` + `RouteInformationParser` |
| | Yok | router yok; `MaterialApp(home: HomePage())` |
| **Model üretimi** | Manuel JSON | `fromJson`, `toJson`, `copyWith`, `==`, `hashCode` açıkça yazılır |
| | json_serializable | `@JsonSerializable()` + `part '*.g.dart'` |
| | Freezed + json_serializable | `@freezed` modeller + `*.freezed.dart` / `*.g.dart` |
| **Depolama** | Shared Preferences / Secure Storage / İkisi de | `core/storage/preferences_storage.dart`, `secure_storage.dart` |
| | Özel | `core/storage/key_value_storage.dart` arayüzü |
| | Yok | depolama dosyası yok |
| **Tema** | Açık + Koyu / Yalnızca açık / Yalnızca koyu | yalnızca seçilen temaları içeren `core/theme/app_theme.dart` |

Her zaman oluşturulanlar: `main.dart`, `app/app.dart`, `app/bootstrap.dart` (hata yönetimi, DI başlatma),
`app/home_page.dart`, `core/config/app_config.dart` (`--dart-define`), `core/constants`, `core/errors`,
`core/utils/result.dart` (`Result` = `Success` | `Failure`), `test/widget_test.dart`.

**Paketler** tek bir `flutter pub add` çağrısıyla eklenir; pub hem birbiriyle hem de *sizin* Flutter
SDK'nızla uyumlu sürümleri seçer ve `^` kısıtıyla yazar (asla `any` değil). Kurulu paketler atlanır. Bu
seçeneği kapatıp paketleri sonra da ekleyebilirsiniz.

## Klasör yapıları

Sihirbaz + bir feature (`products`, alanlar `id: int, name: String`, liste/detay/form sayfaları) ile oluşan yapılar.

### Pragmatik Feature-First · Cubit · GetIt · Service + IService · Dio · GoRouter (varsayılanlar)

```
lib/
├── app/          app.dart · bootstrap.dart · home_page.dart
├── core/
│   ├── config/       app_config.dart
│   ├── constants/    app_constants.dart
│   ├── di/           injection.dart
│   ├── errors/       app_exception.dart
│   ├── extensions/   context_extensions.dart
│   ├── network/      network_manager.dart · network_interceptor.dart
│   ├── routing/      app_router.dart · route_paths.dart
│   ├── storage/      preferences_storage.dart
│   ├── theme/        app_theme.dart
│   └── utils/        app_bloc_observer.dart · result.dart
├── features/
│   └── products/
│       ├── data/
│       │   ├── models/     product_model.dart
│       │   └── services/   i_product_service.dart · product_service.dart
│       └── presentation/
│           ├── cubit/      product_cubit.dart · product_state.dart
│           ├── pages/      products_page.dart · product_detail_page.dart · product_form_page.dart
│           └── widgets/    product_list_tile.dart
├── shared/       dialogs/ · enums/ · formatters/ · helpers/ · models/ · widgets/
└── main.dart
```

### Clean Architecture · Bloc · GetIt + Injectable · Repository + DataSource · HTTP · AutoRoute · Freezed

```
lib/
├── app/          app.dart · bootstrap.dart · home_page.dart
├── core/
│   ├── di/           injection.dart · app_module.dart
│   ├── network/      network_manager.dart
│   ├── routing/      app_router.dart
│   ├── storage/      preferences_storage.dart · secure_storage.dart
│   ├── usecases/     usecase.dart
│   └── …             config · constants · errors · extensions · theme · utils
├── features/
│   └── products/
│       ├── data/
│       │   ├── data_sources/  i_product_remote_data_source.dart · product_remote_data_source.dart
│       │   ├── models/        product_model.dart            (toEntity())
│       │   └── repositories/  product_repository.dart
│       ├── domain/
│       │   ├── entities/      product.dart
│       │   ├── repositories/  i_product_repository.dart
│       │   └── use_cases/     get_products.dart
│       └── presentation/
│           ├── bloc/          product_bloc.dart · product_event.dart · product_state.dart
│           ├── pages/         products_page.dart · product_detail_page.dart · product_form_page.dart
│           └── widgets/       product_list_tile.dart
├── shared/       dialogs/ · enums/ · helpers/ · models/ · widgets/
└── main.dart
```

### Feature-First · state management yok · Riverpod · network yok · routing yok

```
lib/
├── app/          app.dart · bootstrap.dart · home_page.dart
├── core/         config/ · constants/ · di/providers.dart · errors/ · extensions/ · theme/ · utils/result.dart
├── features/
│   └── products/
│       ├── models/      product_model.dart
│       ├── pages/       products_page.dart · product_detail_page.dart · product_form_page.dart
│       ├── providers/   product_providers.dart
│       ├── services/    i_product_service.dart · product_service.dart   (bellek içi)
│       └── widgets/     product_list_tile.dart
├── shared/       helpers/ · widgets/
└── main.dart
```

## Üreticiler

Tüm üreticiler `.flutter_architect/config.json` dosyasını okur, yani seçtiğiniz mimariye uyar. Önce Mimari
Sihirbazını çalıştırın.

| Komut / panel | Girdiğiniz | Oluşturulanlar |
|---|---|---|
| **Feature Oluştur** (Feature'lar bölümü) | ad, state (proje varsayılanı veya Cubit/Bloc/Yok), alanlar, parçalar | model, veri katmanı, Cubit/Bloc, liste/detay/form sayfaları, liste satırı, DI kaydı |
| **Feature İskeleti Oluştur** (Gezgin'de klasöre sağ tık, `Ctrl/Cmd+Alt+Shift+F`) | yalnızca ad | dosya listesi onayından sonra kayıtlı mimarinize göre tüm feature klasörü (model için sorar: normal Dart sınıfı ya da json_serializable / Freezed; seçim hatırlanır) |
| **Cubit Oluştur** | feature | `xxx_cubit.dart` + `xxx_state.dart` (Initial, Loading, Success, Error) |
| **Bloc Oluştur** | feature | `xxx_bloc.dart` + `xxx_event.dart` + `xxx_state.dart` |
| **Service Oluştur** | feature, isteğe bağlı model alanları | arayüz + implementasyon (+ model) |
| **Model Oluştur** | ad, alanlar, feature veya `lib/shared/models` | seçilen serileştirmeyle model |
| **Widget Oluştur** | ad, Stateless / Stateful / Özel (özellikli) | feature içinde veya `lib/shared/widgets` altında widget |
| **Ortak Widget Oluştur** (Gezgin'de sağ tık, `Ctrl/Cmd+Alt+Shift+W`) | ad, Stateless (varsayılan) / Stateful, sarılacak widget: TextFormField, Elevated/Filled/Outlined/Text buton, DropdownButtonFormField | `custom_text_form_field.dart` → gerekli alanlarıyla `CustomTextFormField` (ör. `textEditingController` → `controller:`), tıklanan klasörde veya `lib/shared/widgets` altında |
| **Sayfa Oluştur** | Liste / Detay / Form / Boş | feature'ın Cubit/Bloc'una veya veri katmanına bağlı sayfa |
| **Bağımlılık Kaydet** | `lib/` altından sınıf (önerilir), yaşam döngüsü | DI'nızda kayıt (aşağıya bakın) |
| **Routing Oluştur** | sayfa sınıfı, isteğe bağlı URL yolu | router'ınızda rota (aşağıya bakın) |
| **Network Ekle** | Dio veya HTTP | `NetworkManager`, `NetworkException`, DI kaydı, config güncellemesi; Dio'da ayrıca auth (Bearer token), 401 ve retry interceptor'ları |
| **Depolama Ekle** | Shared Preferences / Secure Storage / İkisi de | depolama sarmalayıcıları, DI kaydı, config güncellemesi |

**Alanlar** virgül veya satırla ayrılmış `ad: Tip` biçiminde yazılır:

```
id: int, name: String, price: double?, active: bool,
tags: List<String>, created_at: DateTime, meta: Map<String, dynamic>, owner: UserModel?
```

**Feature bazlı state management:** proje varsayılanı Cubit olsa bile bir feature Bloc kullanabilir. Seçim
`config.json` içinde `features` altında saklanır.

### Bağımlılık Kaydet

Sınıf, `I<Ad>` arayüzünü uyguluyorsa onunla, yoksa kendisiyle kaydedilir. Zorunlu constructor parametreleri
container'dan çözülür; container'ın sağlayamayacağı değerler (`String`, `int`, callback …) kaydı durdurur ve
önizleme nedenini açıklar.

| DI | Kaydın yeri | Örnek |
|---|---|---|
| GetIt | `core/di/injection.dart`, `// flutter_architect:registrations` işaretinin üstü | `sl.registerLazySingleton<IProductService>(() => ProductService(sl<NetworkManager>()))` |
| GetIt + Injectable | sınıfa annotation (sonra build_runner) | `@LazySingleton(as: IProductService)` |
| Riverpod | `core/di/providers.dart` (bağımlılıklar mevcut provider'lardan) | `final productServiceProvider = Provider<IProductService>((ref) => ProductService(ref.watch(networkManagerProvider)));` |
| Provider | `buildAppProviders()` listesi | `Provider<IProductService>(create: (context) => ProductService(context.read<NetworkManager>()))` |
| Manuel | `AppDependencies` için kod parçası | — |

Yaşam döngüleri: **Lazy singleton** (varsayılan), **Singleton**, **Factory** (her seferinde yeni örnek —
Cubit ve Bloc'lar için). Feature üreticisi *Bağımlılıkları kaydet* açıkken kendi sınıflarını otomatik kaydeder.

### Routing Oluştur

| Router | Eklenenler |
|---|---|
| GoRouter | `RoutePaths` içine `static const String productDetail = '/product-detail';` ve `app_router.dart` içine `GoRoute`; model parametresi `context.push(path, extra: item)` ile aktarılır |
| AutoRoute | `AutoRoute(page: ProductDetailRoute.page, path: '/product-detail')`, sayfaya `@RoutePage()`, argüman importları; build_runner çalıştırın |
| Navigator 1.0 | `onGenerateRoute` tablosuna bir case; model parametresi `settings.arguments`'tan okunur |
| Navigator 2.0 | adım adım talimat (özel delegate'ler otomatik düzenlenmez) |
| Yok | önce sihirbazda bir router seçin |

URL yolu, siz girmezseniz sınıf adından türetilir (`ProductDetailPage` → `/product-detail`). Rotanın
aktaramayacağı değerler isteyen sayfalar (örn. `int id`) için düzenleme yerine kod parçası verilir. Feature
üreticisi sayfalarını doğrudan router'a ekleyebilir (*Sayfaları router'a ekle*).

### Network Ekle / Depolama Ekle

*Network: Yok* veya *Depolama: Yok/Özel* ile başlayan projeler için: sarmalayıcılar oluşturulur, eksikse
`NetworkException` `app_exception.dart`'a eklenir, servisler DI'nıza kaydedilir ve `config.json` güncellenir.
Katmanı zaten olan projelere bu bildirilir ve hiçbir şey değişmez.

## Proje Analizi

**Flutter Architect: Projeyi Analiz Et** (veya *Proje Analizi* bölümü) aktif projeyi inceler ve asla değiştirmez.

| Kontrol | Önem |
|---|---|
| Var olmayan dosyaları gösteren importlar ve `part` dosyaları | Hata |
| Import edilen ama `pubspec.yaml`'da tanımlı olmayan paketler | Hata |
| Kayıtlı mimarinin beklediği ama eksik olan dosyalar | Uyarı |
| `config.json`'un belirttiği teknolojinin paketi kurulu değil | Uyarı |
| Hiçbir Dart dosyasının import etmediği bağımlılıklar (mimarinin sonrası için eklediği paketler *Bilgi*) | Uyarı |
| Tekrarlanan klasörler (`widget` / `widgets`, `Utils` / `utils`) ve benzer feature'lar (`product` / `products`) | Uyarı |
| Aynı anda birden fazla state management, DI veya routing paketi | Bilgi |
| Henüz mimari yapılandırması yok | Bilgi |

Rapor ayrıca klasör yapısını (feature-first, Clean, katman-öncelikli …), dosya sayılarını, feature'ları ve tespit
edilen teknolojileri gösterir. Bir bulguya tıklayınca dosya o satırda açılır; **Raporu dışa aktar** Markdown olarak açar.
build_runner'ın ürettiği dosyalara (`*.g.dart`, `*.config.dart` …) yapılan importlar raporlanmaz.

## Özel şablonlar

Şablonlar projenizde durur; böylece tüm ekip sürüm kontrolü üzerinden paylaşır:

```
.flutter_architect/templates/
└── team_feature/
    ├── template.json                       ad, açıklama
    └── files/
        └── lib/features/{{feature.snake}}/
            ├── data/models/{{entity.snake}}_model.dart
            └── presentation/cubit/{{entity.snake}}_cubit.dart
```

1. **Şablonlar** bölümü → *Şablon oluştur* → başlangıcı seçin (mevcut mimariniz için tam feature, Cubit, Bloc,
   model + veri katmanı, model veya sayfa) → **Yerleşikten oluştur**.
2. Şablon klasöründeki dosyaları düzenleyin, ekleyin veya silin. Yollar ve içerikler aşağıdaki yer tutucuları kullanabilir.
3. **Kullan** → bir ad girin (örn. `order items`) → **Önizle** → **Dosyaları oluştur** (tüm üreticilerdeki önizleme,
   onay ve geri alma aynen geçerlidir).
4. **Dışa aktar** şablonu tek bir `.fatemplate.json` dosyası olarak kaydeder; **Şablon içe aktar…** başka projeye ekler.

| Yer tutucu | `my_app` içinde `order items` |
|---|---|
| `{{package}}` | `my_app` |
| `{{feature.snake}}` / `{{feature.camel}}` / `{{feature.pascal}}` | `order_items` / `orderItems` / `OrderItems` |
| `{{feature.kebab}}` / `{{feature.title}}` / `{{feature.words}}` | `order-items` / `Order Items` / `order items` |
| `{{entity.snake}}` / `{{entity.camel}}` / `{{entity.pascal}}` | `order_item` / `orderItem` / `OrderItem` |
| `{{entity.kebab}}` / `{{entity.title}}` / `{{entity.words}}` | `order-item` / `Order Item` / `order item` |

Şablonlar **mantıksızdır (logic-less)**: yer tutucular değiştirilir, hiçbir şey çalıştırılmaz; bu yüzden başkasından
alınan bir şablon bilgisayarınızda kod çalıştıramaz. Üretilen dosyalar yalnızca `lib/` veya `test/` altına
yazılabilir; bilinmeyen yer tutucular ve güvensiz yollar hiçbir şey yazılmadan reddedilir.

## Güvenlik

- **Önce önizleme** — her işlem, bir şey yazılmadan önce yeni, değişmeyecek ve mevcut dosyaları listeler.
- **Mevcut dosyalar korunur**, siz işaretlemedikçe değiştirilmez; **Karşılaştır** yan yana fark gösterir.
  Yalnızca dokunulmamış `flutter create` şablon dosyaları ve amaçlanan güncellemeler (DI kayıtları, config) önceden seçilidir.
- **Deneme raporu (dry run)** — ne olacağını gösteren Markdown rapor; hiçbir şey yazılmaz.
- **Ya hep ya hiç** — yazma başarısız olursa veya iptal ederseniz o ana kadar yazılanlar geri alınır.
- **Geri al** — son işlemi pencere yenilense bile geri alır; sonradan düzenlediğiniz dosyalar korunur.
- **Yol koruması** — üretilen yollar proje dışına çıkamaz (`..`, mutlak yollar ve ayrılmış adlar reddedilir).
- **Biçimlendirilmiş çıktı** — kod önizlemeden önce sizin `dart format`'ınızla biçimlendirilir; incelediğiniz kod, yazılan kodun aynısıdır.
- **Gizli ve çevrimdışı** — telemetri ve sunucu yok; kodunuz bilgisayarınızdan çıkmaz.

## Komutlar ve ayarlar

Tüm komutlar Komut Paleti'nde **Flutter Architect:** altındadır — Paneli Aç · Mimariyi Başlat · Feature
Oluştur · Feature İskeleti Oluştur · Cubit Oluştur · Bloc Oluştur · Service Oluştur · Model Oluştur · Widget Oluştur · Ortak Widget Oluştur · Sayfa Oluştur ·
Bağımlılık Kaydet · Routing Oluştur · Projeyi Analiz Et · Ayarları Aç ·
Flutter Projelerini Yenile.

| Ayar | Varsayılan | Açıklama |
|---|---|---|
| `flutterArchitect.language` | `auto` | Arayüz dili: `auto`, `en`, `tr` |
| `flutterArchitect.showStatusBarItem` | `true` | Aktif Flutter projesini durum çubuğunda göster |

## Sık sorulanlar

**Projem görünmüyor.** Projede `flutter: sdk: flutter` içeren bir `pubspec.yaml` olmalı. *Flutter
Projelerini Yenile* komutunu kullanın. `.gitignore` ile yok sayılan klasörler taranmaz.

**Üretilen kod `build_runner` istiyor.** Injectable, AutoRoute, json_serializable ve Freezed kod üretimi
kullanır. Sonuç ekranındaki **build_runner çalıştır** düğmesine basın veya
`dart run build_runner build --delete-conflicting-outputs` çalıştırın.

**Seçimlerimi sonra değiştirebilir miyim?** Evet. Sihirbazı tekrar çalıştırın: kayıtlı seçimlerle başlar,
nelerin değiştiğini gösterir ve yalnızca eksik dosyaları oluşturur. Mevcut kod asla otomatik yeniden yazılmaz.

**Yeni sayfalar router'a nasıl eklenir?** *Routing Oluştur*'u kullanın veya feature oluştururken *Sayfaları
router'a ekle* seçeneğini işaretleyin.

**Üretilen DI veya router dosyalarını düzenleyebilir miyim?** Evet. Düzenlemeler noktasaldır: kayıt işaretin
üstüne eklenir, rota mevcut listeye eklenir. Yapı tanınmazsa hiçbir şey değiştirilmez ve eklemeniz gereken kod verilir.

## Lisans

[MIT](LICENSE)
