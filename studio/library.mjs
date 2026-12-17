// Stable keys; dimensions in mm. Last column is a procedural geometry family.
export const library = {};
function group(category, rows, kit = false) {
  for (const row of rows.trim().split("\n")) {
    const [key, name, size, shape = "panel"] = row.split("|");
    library[key] = {
      category,
      name,
      size: size.split("x").map(Number),
      shape,
      kit,
    };
  }
}
group(
  "Ruang keluarga",
  `
sofa|Sofa|2300x900x880|sofa
love|Loveseat|1500x850x850|sofa
arm|Kursi santai|850x850x900|sofa
chaise|Chaise longue|900x1650x800|sofa
ottoman|Ottoman|700x500x420|pouf
pouf|Pouf|450x450x440|pouf
coffee|Meja kopi|1100x550x420|table
side|Meja samping|450x450x550|table
console|Meja konsol|1200x350x800|table
rack|Rak TV|2200x450x550|cabinet
media|Kabinet media|1600x400x600|drawer
book|Rak buku|900x320x2000|shelf
display|Rak pajangan|1200x380x1700|shelf`,
);
group(
  "Kamar tidur",
  `
bed|Tempat tidur|1800x2100x1000|bed
single|Dipan single|900x2000x900|bed
twin|Dipan super single|1200x2000x950|bed
queen|Dipan queen|1600x2000x1050|bed
king|Dipan super king|2000x2000x1100|bed
night|Nakas|500x420x550|drawer
wardrobe|Lemari|2000x600x2400|cabinet
closet2|Lemari dua pintu|1000x600x2100|double
closet1|Lemari satu pintu|550x550x2000|single
dresser|Laci pakaian|1200x500x900|drawer
vanity|Meja rias|1000x480x760|table
bench|Bangku kaki ranjang|1250x450x460|pouf
linen|Rak linen|800x450x1800|shelf`,
);
group(
  "Dapur & makan",
  `
counter|Kitchen set|3000x650x900|cabinet
island|Kitchen island|1800x900x900|double
bar|Meja bar|1500x550x1050|table
barseat|Bangku bar|400x400x750|table
pantry|Kabinet pantry|1000x600x2300|double
base|Kabinet dasar|600x600x850|single
upper|Kabinet gantung|900x350x750|double
spice|Rak bumbu|600x160x450|shelf
dishes|Rak piring|800x350x650|shelf
buffet|Bufet makan|1600x450x900|cabinet
dining4|Meja makan 4 kursi|1200x800x750|table
dining6|Meja makan 6 kursi|1800x900x750|table
dining8|Meja makan 8 kursi|2400x1000x750|table
diningseat|Kursi makan|460x500x920|seat
cart|Troli dapur|700x420x880|shelf`,
);
group(
  "Kantor & belajar",
  `
table|Meja|1400x720x750|table
seat|Kursi|550x550x900|seat
desk|Meja kerja|1600x800x750|table
study|Meja belajar|1000x550x730|table
standing|Meja berdiri|1200x650x1100|table
conference|Meja rapat|3000x1200x750|table
pedestal|Laci pedestal|420x550x650|drawer
archive|Lemari arsip|900x450x1850|double
printer|Rak printer|600x500x750|shelf
staff|Kursi staf|580x600x1000|seat
visitor|Kursi tamu|500x530x840|seat
screen|Sekat kantor|1200x40x1500`,
);
group(
  "Kamar mandi & laundry",
  `
sink|Vanitas|1200x550x850|sink
smallSink|Kabinet wastafel|650x460x820|sink
mirror|Cermin dinding|800x25x900
bathShelf|Rak handuk|600x300x1500|shelf
medicine|Lemari obat|500x180x650|single
laundry|Kabinet laundry|1200x650x900|double
washShelf|Rak deterjen|450x300x1050|shelf
fold|Meja lipat pakaian|1100x550x900|table`,
);
group(
  "Foyer & penyimpanan",
  `
shoe|Rak sepatu|900x320x1000|shelf
shoeBench|Bangku sepatu|1000x380x480|shelf
hall|Kabinet foyer|1200x400x1100|double
storage|Lemari gudang|1500x600x2100|cabinet
tall|Rak gudang|1200x500x2100|shelf
box|Peti penyimpanan|900x480x500|pouf
partition|Partisi rak terbuka|1500x300x1950|shelf
floating|Ambalan melayang|1000x240x36`,
);
group(
  "Komersial & retail",
  `
reception|Meja resepsionis|2400x750x1100|cabinet
cash|Meja kasir|1200x650x1000|double
gondola|Rak gondola|1200x550x1800|shelf
showcase|Etalase toko|1500x500x1000|shelf
plinth|Podium produk|500x500x900
cafe|Meja kafe|700x700x740|table
booth|Sofa booth|1600x650x1150|sofa
wait|Bangku tunggu|1800x500x450|pouf
locker|Loker staf|1200x500x1800|cabinet`,
);
group(
  "Anak & teras",
  `
kidBed|Dipan anak|800x1600x760|bed
kidDesk|Meja anak|800x500x540|table
kidSeat|Kursi anak|350x350x600|seat
toy|Rak mainan|900x350x700|shelf
patio|Bangku teras|1400x480x450|table
outdoor|Kursi teras|650x650x820|seat
balcony|Meja balkon|600x450x730|table`,
);
group(
  "Panel & struktur",
  `
leftPanel|Panel samping kiri|18x580x720
rightPanel|Panel samping kanan|18x580x720
bottom|Panel dasar|564x580x18
top|Panel atas|564x580x18
back|Panel belakang|600x6x720
divider|Sekat vertikal|18x550x684
shelf|Ambalan internal|564x540x18
plinthPanel|Panel plint|600x18x100
brace|Penguat horizontal|564x80x18
rail|Balok pengikat|564x18x80
worktop|Top table|600x620x30
desktop|Daun meja|1200x600x25
wallPanel|Panel dinding|600x12x2400`,
  true,
);
group(
  "Pintu & laci",
  `
door|Daun pintu|596x18x716
halfDoor|Pintu separuh|297x18x716
slide|Pintu geser|600x20x2000
glass|Panel kaca|500x6x600
face|Muka laci|596x18x200
tray|Dasar laci|520x460x9
traySide|Sisi laci|12x460x140
trayBack|Belakang laci|496x12x140
drawerBox|Kotak laci|540x480x150|tray`,
  true,
);
group(
  "Kaki & aksesori",
  `
leg|Kaki meja|50x50x725
foot|Kaki kabinet|50x50x100
handle|Handle horizontal|160x32x15
pull|Handle vertikal|15x32x160
knob|Kenop|30x30x30
hinge|Engsel|35x15x60
runner|Rel laci|12x450x45
rod|Batang gantung|564x25x25
support|Penyangga rak|20x180x150
cushion|Bantalan duduk|550x550x100|pouf`,
  true,
);
