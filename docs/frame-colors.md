# Frame color inventory

Source: `items/frameInventory.csv`, which has 624 rows covering 226 frame products from CB2, Crate & Barrel, IKEA, Pottery Barn, Target and West Elm. It's a catalog of frames these shops sell, not a list of frames you own.

The Finish column uses about 85 different spellings for colors, so they're grouped into families below.

| Color family | Products | Size rows | Finishes grouped in | Retailers |
|---|---|---|---|---|
| Black | 68 | 188 | black, matte black, soft black, black stained, graphite | All six |
| White | 27 | 85 | white | CB2, IKEA, Pottery Barn, Target, West Elm |
| Natural / light wood | 23 | 78 | natural, light wood, wheat, light ash, birch effect, pine, acacia, tan | IKEA, Pottery Barn, Target, West Elm, Crate & Barrel |
| Brass | 23 | 62 | brass, polished brass, antique brass | CB2, Crate & Barrel, Pottery Barn, Target, West Elm |
| Silver | 21 | 52 | silver, warm silver, antique silver | Crate & Barrel, Pottery Barn, Target, West Elm |
| Brown / dark wood | 19 | 41 | brown, dark brown, dark ash | Target, West Elm, IKEA |
| Gold | 18 | 50 | gold, matte gold, gilded gold, antique gold | Target, IKEA, West Elm, Crate & Barrel, Pottery Barn |
| Walnut | 15 | 50 | walnut, dark/light walnut, walnut effect | Crate & Barrel, West Elm, IKEA, Pottery Barn |
| Bronze | 7 | 24 | bronze, antique bronze | Crate & Barrel, West Elm, Pottery Barn |
| Oak | 7 | 21 | oak, dark oak, oak effect | Crate & Barrel, Target, IKEA |
| Gray | 7 | 22 | gray | Pottery Barn |
| Green | 7 | 12 | green, dark green, olive, light/pale gray-green | Crate & Barrel, Target, West Elm, IKEA, Pottery Barn |
| Red | 6 | 12 | red | Target, IKEA, Pottery Barn |
| Stone | 5 | 8 | white marble, green marble, Calacatta marble, travertine | CB2, Crate & Barrel |
| White / cream | 4 | 8 | bone, cream, ivory | Crate & Barrel, Pottery Barn, Target |
| Burlwood | 3 | 10 | burlwood | Crate & Barrel, West Elm |
| Clear / acrylic | 2 | 6 | clear, acrylic | Crate & Barrel, Target |
| Multicolored | 2 | 3 | multicolored | Target |
| Blue | 1 | 2 | dark gray-blue | IKEA |
| Rattan | 1 | 2 | rattan | IKEA |

## Reading the table

- **Products and size rows:** "Products" counts distinct frames. "Size rows" counts each size of a frame separately.
- **Multi-color products:** some Pottery Barn products list every color they come in (for example "natural, black, gray, white, dark-walnut"). Those count once under each of their colors, so the Products column adds up to more than 226.

## Products with no finish

These 37 products have an empty Finish column and aren't counted above. Many names hint at the color, for example Heritage Brass, Silver Plated, Walnut Carved Wood and Weston Hanging Iron – Bronze.

**Pottery Barn (36):** Abigail Frames; Antique Brass Rope Gallery Frame; Ashley Stark Marble Arched Frame; Bondi Frames; Burlwood Gallery Frames; Byron Frames; Canon Frames; Chris Loves Julia Wood Hanging Frames; Everson Frames; Grayson Frames; Hagen Picture Frames (silver); Heritage Brass Frame; Metal Clad Arch Frame; Mother-of-Pearl Frames; Newport Frames; Personalized Silver-Plated Grosgrain Ribbon Mat Frame - Red; Printed Floral Enamel Frames; Raffia Frames; Reese Gallery Frames; Reign Wall Mounted Floating Frames; Scalloped Wood Frames; Sedona Frames; Silver Plated Frames; Stewart Plaid Mat Metal Frame; Stowe Modern Metal Frames (7x9, 11x13, 14x17, 16x20, 24x30); Stowe Plaid Frame; Walnut Carved Wood Frames; Webster Gallery Frame; Weston Hanging Iron Frames - Bronze; Wood Gallery Frames (9x11, 10x10, 27x39).

**West Elm (1):** Simply Framed Metal Gallery Frame.

## Coverage for the onboarding looks

- **Well covered:** black, white and warm wood.
- **Thin:** rattan, the main frame for Boho, has only one product (IKEA). Light oak, Japandi's signature frame, is limited to a handful of oak products.
