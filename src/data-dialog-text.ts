const en = {
  documentation: "MODEL DOCUMENTATION",
  dialogLede: "The geography behind the miniature.",
  mapped: "Mapped geography",
  osmCredit: "© OpenStreetMap contributors",
  overtureCredit: "Overture Maps attribution",
  measured: "Measured surface",
  demSource: "Copernicus DEM source",
  estimated: "Estimated & simulated",
  closeSources: "Close data sources",
  mappedInfo: "Building footprints, street alignments and land use come from geographic records. Source-reported heights retain their provenance. Select a building to inspect its height.",
  measuredInfo: "Copernicus GLO-30 supplies radar-derived surface elevations at approximately 30 m spacing. Buildings and vegetation can influence these values.",
  estimatedInfo: "Missing heights, facade details, roof styling and untagged road widths are estimates. Roof tile, slate and plaster textures, wall weathering and ground tone variation are procedural shading, not photographed or mapped. Varied roof shapes, facade styles, district types (waterfront, market street, hillside, inner residential), blank party walls and roof/facade details (chimneys, water tanks, solar heaters, air-conditioning units) are generated from footprints and terrain, not mapped. Traffic, boats and decorative vegetation are simulated. Decorative vegetation (round broadleaf, cypress/poplar, umbrella pine and olive silhouettes) is placed procedurally by context. Kerbs, sidewalks, road markings and the promenade paving are generated from road class and estimated width, not mapped; the drawn promenade width (about 5 m, clamped to the sea and buildings) is estimated, wider than the mapped footway. Mosque footprints and the pier outline are mapped, but their domes, minarets, planks, piles and railings are estimated detail. The \"Saat Kulesi\" point is mapped (OpenStreetMap node, tagged as a memorial) but its clock-tower shape is estimated detail drawn from owner-supplied reference photographs, used for appearance only. The sea wall, breakwater rocks, street furniture and green kerb trim are estimated. Around the tower and İskele square the facade and roof colours of some buildings and the fountain bed, dolphins, minibuses, parked cars, trees and kiosk are estimated art direction from the same photographs (appearance only). The same applies around Balık Pazarı Camii and the old market lanes (timber-frame and oriel facades, paving, cafe tables, plane trees).",
  mobilityProvenance: "Bridge locations and stream, ditch and canal alignments come from OpenStreetMap. Culverts are omitted from the visible water surface. Bridge deck heights and waterway widths without mapped values are estimated. Car silhouettes, ferry details and pedestrian styling are estimated. Simulated headlights and rear lights glow at night. Simulated foam wakes are visible throughout the day. Pedestrian, road traffic, boat and ferry movements are simulated along routes based on static map geometry. Live traffic counts, vessel tracking and timetables are outside the simulation’s data sources.",
  iskeleProvenance: "At İskele, the pier hall, moored vessels, decorative paving, raised beds with olives, shrubs and seating, lamps, kiosks, parked cars and apartment colours, balcony slabs and awnings are estimated. Buildings use mapped footprints and estimated heights. Water colour uses distance from the mapped coast as a proxy for depth. Shoreline ripples, reflections and foam are simulated. Warm halos and pools of light from the quay, pier and plaza lamps are simulated at dusk and at night.",
  pierModelled: "The pier’s hand-modelled detail is estimated; OpenStreetMap supplies its outline.",
};

const tr: Record<keyof typeof en, string> = {
  documentation: "MODEL BELGELERİ",
  dialogLede: "Minyatür modelin coğrafyası.",
  mapped: "Haritadan alınan veriler",
  osmCredit: "© OpenStreetMap katkıda bulunanları",
  overtureCredit: "Overture Maps atıf bilgileri",
  measured: "Ölçülen yüzey",
  demSource: "Copernicus DEM kaynağı",
  estimated: "Tahmin ve simülasyon",
  closeSources: "Veri kaynaklarını kapat",
  mappedInfo: "Binaların taban izleri, yol güzergâhları ve arazi kullanımı coğrafi kayıtlardan alınır. Kaynakta bildirilen yüksekliklerin hangi kayda dayandığı belirtilir. Yüksekliğini incelemek için bir bina seçin.",
  measuredInfo: "Copernicus GLO-30, radar ölçümlerinden elde edilen yüzey yüksekliklerini yaklaşık 30 m aralıklarla sağlar. Binalar ve bitki örtüsü bu değerleri etkileyebilir.",
  estimatedInfo: "Eksik bina yükseklikleri, cephe ayrıntıları, çatı biçimleri ve haritada belirtilmeyen yol genişlikleri tahminidir. Kiremit, arduvaz ve sıva dokuları, duvarlardaki yıpranma ve zemin tonu farklılıkları işlemsel gölgelendirmeyle oluşturulur. Farklı çatı ve cephe biçimleri, bölge tipleri (sahil, çarşı sokağı, yamaç, iç kesimlerdeki konut mahalleleri), penceresiz bitişik duvarlar ve çatı ile cephe ayrıntıları (bacalar, su depoları, güneş enerjili su ısıtıcıları, klima üniteleri) bina taban izleri ve araziden türetilir. Trafik, tekneler ve dekoratif bitki örtüsü simülasyondur. Yuvarlak taçlı geniş yapraklı ağaçlar, servi ve kavaklar, fıstık çamları ve zeytin ağaçları çevreye göre otomatik yerleştirilir. Bordürler, kaldırımlar, yol çizgileri ve sahil yürüyüş yolunun döşemesi yol sınıfından ve tahmini genişlikten türetilir. Sahil yürüyüş yolunun modeldeki genişliği tahminen 5 m’dir. Deniz ve binalar bu genişliği sınırlar ve modeldeki yol haritadaki yaya yolundan daha geniştir. Camilerin taban izleri ve iskelenin sınırı haritadan alınır. Kubbeler, minareler, tahtalar, kazıklar ve korkuluklar tahminidir. Saat Kulesi’nin konumu, anıt olarak etiketlenmiş bir OpenStreetMap noktasından alınmıştır. Kulenin biçimi, proje sahibinin yalnızca görünüm referansı olarak sağladığı fotoğraflardan tahmin edilmiştir. Deniz duvarı, dalgakıran kayaları, kent mobilyaları ve yeşil bordürler tahminidir. Kule ve İskele meydanı çevresindeki bazı binaların cephe ve çatı renkleri, havuz, yunus heykelleri, minibüsler, park hâlindeki araçlar, ağaçlar ve büfe aynı fotoğraflara dayanılarak görsel amaçla modellenmiştir. Balık Pazarı Camii ve eski çarşı sokaklarındaki ahşap karkaslı ve cumbalı cepheler, döşemeler, kafe masaları ve çınarlar da aynı yöntemle modellenmiştir.",
  mobilityProvenance: "Köprülerin konumları ile dere, hendek ve kanal güzergâhları OpenStreetMap’ten alınmıştır. Menfezler su yüzeyinde gösterilmez. Köprü tabliyesi yükseklikleri ve haritada genişliği belirtilmeyen su yollarının genişlikleri tahminidir. Araç silüetleri, feribot ayrıntıları ve yayaların görünümü tahminidir. Simüle edilen ön farlar ve arka lambalar gece yanar. Teknelerin simüle edilen köpüklü izleri gün boyunca görünür. Yaya, kara trafiği, tekne ve feribot hareketleri sabit harita geometrisine dayanan güzergâhlarda simüle edilir. Trafik sayımları, anlık gemi konumları ve sefer tarifeleri simülasyonun girdisi değildir.",
  iskeleProvenance: "İskele’deki bekleme salonu, bağlı tekneler ve vapur, dekoratif döşeme, zeytin ağaçları, çalılar ve oturma yerleriyle düzenlenen yükseltilmiş bitki adaları, aydınlatma direkleri, büfeler, park hâlindeki araçlar ve apartmanların renkleri, balkon döşemeleri ve tenteleri tahminidir. Binaların taban izleri haritadan alınmıştır ve yükseklikleri tahminidir. Su rengi, haritadaki kıyıya olan uzaklık derinlik göstergesi olarak kullanılarak belirlenir. Kıyıdaki dalgacıklar, yansımalar ve köpük simülasyondur. Alacakaranlıkta ve gece rıhtım, iskele ve meydandaki lambaların çevresindeki sıcak parıltı ve zemine düşen ışık simülasyondur.",
  pierModelled: "İskelenin elle modellenmiş ayrıntıları tahminidir. İskele dış hattı OpenStreetMap kaynaklıdır.",
};

export const DATA_DIALOG_TEXT = { en, tr };

export const DATA_DIALOG_FORMAT = {
  en: {
    summary: (buildings: string, roads: string, samples: string) => `${buildings} building footprints · ${roads} road segments · ${samples} elevation samples`,
    overtureRelease: (release: string) => `Overture release ${release}.`,
    estimatedCount: (count: string) => `${count} displayed building heights are estimated in this extract.`,
  },
  tr: {
    summary: (buildings: string, roads: string, samples: string) => `${buildings} bina taban izi · ${roads} yol kesimi · ${samples} yükseklik örneği`,
    overtureRelease: (release: string) => `Overture sürümü ${release}.`,
    estimatedCount: (count: string) => `Bu veri kesitinde gösterilen ${count} binanın yüksekliği tahminidir.`,
  },
};
