# Thirukkural benchmark

Runs A to D search the 1,330 kurals of Project Madurai's page for queries that a script built. See [how it works](../README.md).

- **A** is PostgreSQL substring search, **B** is PostgreSQL full-text search, and **C** is a plain letter-by-letter transliteration with trigram matching.
- **D** is pg_tamil.

**These are not queries typed by readers.** The figures do not count towards gate G4.

## Right answer first

For a whole kural, the right answer is its number. For every other query it is the line itself.

| Query | n | A | B | C | D |
| --- | --- | --- | --- | --- | --- |
| Tamil, one full line | 200 | 100.0% | 100.0% | 100.0% | **100.0%** |
| Tamil, two words from a line | 200 | 100.0% | 100.0% | 100.0% | **100.0%** |
| Tamil, a line without its spaces | 200 | 100.0% | 0.0% | 99.5% | **100.0%** |
| Tamil, a line with one confused letter (ர/ற, ல/ள/ழ, ன/ண) | 200 | 0.0% | 0.0% | 100.0% | **100.0%** |
| Tanglish, one full line | 400 | 0.0% | 0.0% | 93.3% | **99.8%** |
| Tanglish, the first two words of a kural | 200 | 0.0% | 0.0% | 88.5% | **98.0%** |
| Tanglish, a line with one letter missing or swapped | 200 | 0.0% | 0.0% | 86.5% | **96.5%** |
| Tamil, the whole kural | 200 | 0.0% | 0.0% | 100.0% | **100.0%** |
| Tanglish, the whole kural | 200 | 0.0% | 0.0% | 48.0% | **77.0%** |
| Tanglish, the whole kural with two typing mistakes | 200 | 0.0% | 0.0% | 30.0% | **6.5%** |

## Right answer in the top five

| Query | n | A | B | C | D |
| --- | --- | --- | --- | --- | --- |
| Tamil, one full line | 200 | 100.0% | 100.0% | 100.0% | **100.0%** |
| Tamil, two words from a line | 200 | 100.0% | 100.0% | 100.0% | **100.0%** |
| Tamil, a line without its spaces | 200 | 100.0% | 0.0% | 100.0% | **100.0%** |
| Tamil, a line with one confused letter (ர/ற, ல/ள/ழ, ன/ண) | 200 | 0.0% | 0.0% | 100.0% | **100.0%** |
| Tanglish, one full line | 400 | 0.0% | 0.0% | 93.8% | **99.8%** |
| Tanglish, the first two words of a kural | 200 | 0.0% | 0.0% | 89.0% | **98.5%** |
| Tanglish, a line with one letter missing or swapped | 200 | 0.0% | 0.0% | 86.5% | **96.5%** |
| Tamil, the whole kural | 200 | 0.0% | 0.0% | 100.0% | **100.0%** |
| Tanglish, the whole kural | 200 | 0.0% | 0.0% | 48.0% | **77.0%** |
| Tanglish, the whole kural with two typing mistakes | 200 | 0.0% | 0.0% | 30.0% | **6.5%** |

## Wrong answer to a line that is not there

Lower is better.

| Query | n | A | B | C | D |
| --- | --- | --- | --- | --- | --- |
| Tamil, a line of another work (Nālaṭiyār) | 200 | 0.0% | 0.0% | 6.0% | **0.0%** |
| Tanglish, a line of another work (Nālaṭiyār) | 200 | 0.0% | 0.0% | 2.0% | **1.0%** |
| Tanglish, two lines in a row of another work (Nālaṭiyār) | 200 | 0.0% | 0.0% | 0.0% | **0.0%** |

## Time per search

One search at a time, all sets together, after 120 untimed warm-up queries spread over the sets. The runs follow each other, so small differences mean little.

| Run | p50 ms | p95 ms |
| --- | --- | --- |
| A | 7.8 | 8.2 |
| B | 2.9 | 3.0 |
| C | 3.3 | 4.8 |
| D | 6.2 | 15.1 |

## Every miss of pg_tamil

| Id | Query | Right kural | Found |
| --- | --- | --- | --- |
| roman-line-220 | poikkaaivu kaaidhien nenju | 1246 | no answer |
| roman-opening-017 | innaa enaththaan | 316 | other kurals only |
| roman-opening-057 | alavarindhaar nenjath | 288 | 2nd |
| roman-opening-162 | enaiththaanum egngnaandrum | 317 | no answer |
| roman-opening-180 | thurandhaarin thooimai | 159 | no answer |
| roman-typo-009 | maalai mlarumin noi | 1227 | no answer |
| roman-typo-023 | enaiththaaum egngnaandrum yaarkkum manaththaanaam | 317 | no answer |
| roman-typo-075 | eildhena illirappaan eydhumenj gnaandrum | 145 | no answer |
| roman-typo-114 | kutram marayiaa vazhi | 846 | no answer |
| roman-typo-124 | emur ravariunm ezhai thamiyanaaip | 873 | no answer |
| roman-typo-129 | nannayanj chedyhu vital | 314 | no answer |
| roman-typo-169 | vansol vazhagnu vadhu | 99 | no answer |
| roman-couplet-001 | inpam katalmatruk kaamam aqdhatungaal thunpam adhanir peridhu | 1166 | no answer |
| roman-couplet-004 | irundhulli enparidhal nenje parindhullal paidhalnoi seydhaarkan il | 1243 | no answer |
| roman-couplet-005 | kaalai arumpip pakalellaam podhaaki maalai malarumin noi | 1227 | no answer |
| roman-couplet-006 | anjaamai allaal thunaiventaa enjaamai enni itaththaal seyin | 497 | no answer |
| roman-couplet-007 | theeyavai seydhaar ketudhal nizhaldhannai veeyaadhu atiurain thatru | 208 | no answer |
| roman-couplet-010 | natpirku veetrirukkai yaadhenin kotpindri ollumvaai oondrum nilai | 789 | no answer |
| roman-couplet-020 | izhukkal utaiyuzhi ootrukkol atre ozhukka mutaiyaarvaaich chol | 415 | no answer |
| roman-couplet-024 | ikalennum evvanoi neekkin thavalillaath thaavil vilakkam tharum | 853 | no answer |
| roman-couplet-029 | anparivu aaraaindha solvanmai thoodhuraippaarkku indri yamaiyaadha moondru | 682 | no answer |
| roman-couplet-040 | andhanar noorkum araththirkum aadhiyaai nindradhu mannavan kol | 543 | no answer |
| roman-couplet-041 | thunainalam aakkam tharuum vinainalam ventiya ellaan tharum | 651 | no answer |
| roman-couplet-046 | ullotri ulloor nakappatuvar egngnaandrum kallotrik kansaai pavar | 927 | no answer |
| roman-couplet-054 | uraaarkku urunoi uraippaai katalaich cheraaaai vaazhiya nenju | 1200 | no answer |
| roman-couplet-057 | vaari perukki valampatuththu utravai aaraaivaan seyka vinai | 512 | no answer |
| roman-couplet-059 | neerum nizhaladhu inidhe pulaviyum veezhunar kanne inidhu | 1309 | no answer |
| roman-couplet-060 | kolarkaridhaaik kontakoozhth thaaki akaththaar nilaikkelidhaam neeradhu aran | 745 | no answer |
| roman-couplet-066 | aravinaiyum aandra porulum piravinaiyum peneval seyvaarkan il | 909 | no answer |
| roman-couplet-070 | nanavinaal kantadhooum aange kanavundhaan kanta pozhudhe inidhu | 1215 | no answer |
| roman-couplet-083 | thooimai thunaimai thunivutaimai immoondrin vaaimai vazhiyuraippaan panpu | 688 | no answer |
| roman-couplet-086 | gnaalam karudhinung kaikootung kaalam karudhi itaththaar seyin | 484 | no answer |
| roman-couplet-088 | katrila naayinung ketka aqdhoruvarku orkaththin ootraan thunai | 414 | no answer |
| roman-couplet-090 | thavamum thavamutaiyaarkku aakum adhanai aqdhilaar merkol vadhu | 262 | no answer |
| roman-couplet-092 | akalaadhu anukaadhu theekkaaivaar polka ikalvendharch cherndhozhuku vaar | 691 | no answer |
| roman-couplet-111 | seviyir suvaiyunaraa vaayunarvin maakkal aviyinum vaazhinum en | 420 | no answer |
| roman-couplet-120 | thotangarka evvinaiyum ellarka mutrum itanganta pinal ladhu | 491 | no answer |
| roman-couplet-121 | insolaal eeram alaiip patiruilavaam semporul kantaarvaaich chol | 91 | no answer |
| roman-couplet-133 | thotirsutin alladhu kaamanoi pola vitirsutal aatrumo thee | 1159 | no answer |
| roman-couplet-134 | itamellaam kollaath thakaiththe itamillaak kaalum iravollaach chaalpu | 1064 | no answer |
| roman-couplet-137 | enporula vaakach chelachchollith thaanpirarvaai nunporul kaanpa tharivu | 424 | no answer |
| roman-couplet-140 | kotumpuruvam kotaa maraippin natungagnar seyyala manival kan | 1086 | no answer |
| roman-couplet-142 | araththaatrin ilvaazhkkai aatrin puraththaatril pooip peruva thevan | 46 | no answer |
| roman-couplet-145 | kutram ilanaaik kutiseydhu vaazhvaanaich chutramaach chutrum ulaku | 1025 | no answer |
| roman-couplet-146 | nillaadha vatrai nilaiyina endrunarum pullari vaanmai katai | 331 | no answer |
| roman-couplet-147 | vizhuppetrin aqdhoppadhu illaiyaar maattum azhukkaatrin anmai perin | 162 | no answer |
| roman-couplet-149 | nallinaththi noongun thunaiyillai theeyinaththin allar patuppadhooum il | 460 | no answer |
| roman-couplet-153 | arivuru vaaraaindha kalviim moondran serivutaiyaan selka vinaikku | 684 | no answer |
| roman-couplet-158 | pariyadhu koorngottadhu aayinum yaanai veruum pulidhaak kurin | 599 | no answer |
| roman-couplet-160 | inianna ninnotu soozhvaaryaar nenje thuniseydhu thuvvaaikaan matru | 1294 | no answer |
| roman-couplet-169 | thuliyinmai gnaalaththirku etratre vendhan aliyinmai vaazhum uyirkku | 557 | no answer |
| roman-couplet-180 | thandhai makarkaatrum nandri avaiyaththu mundhi iruppach cheyal | 67 | no answer |
| roman-couplet-182 | theeppaala thaanpirarkan seyyarka noippaala thannai atalventaa thaan | 206 | no answer |
| roman-couplet-184 | eendra pozhudhin peridhuvakkum thanmakanaich chaandron enakketta thaai | 69 | no answer |
| roman-couplet-189 | enaiththonaru inidhekaan kaamamdhaam veezhvaar ninaippa varuvadhondru el | 1202 | no answer |
| roman-couplet-193 | ollumvaa yellaam vinainandre ollaakkaal sellumvaai nokkich cheyal | 673 | no answer |
| roman-couplet-194 | kooraamai nokkake kuripparivaan egngnaandrum maaraaneer vaiyak kani | 701 | no answer |
| roman-couplet-200 | manandhooimai seyvinai thooimai irantum inandhooimai thoovaa varum | 455 | no answer |
| roman-couplet-typo-001 | sviyir suvaiyunaraa vaayunarvin maakkal aviyinum vazhinum en | 420 | no answer |
| roman-couplet-typo-002 | kayiari yaamai utaiththe proulkotuththu meyyari yaamai kolal | 925 | no answer |
| roman-couplet-typo-003 | theraan thelivum thelindhaanan aiyuravum theeraa iumpai tharum | 510 | no answer |
| roman-couplet-typo-004 | avviya nenjaththaan aakkamum sevivyaan kteum ninaikkap patum | 169 | no answer |
| roman-couplet-typo-005 | thondrin puazhotu thodnruka aqdhilaar thondralin thondraamai nandru | 236 | no answer |
| roman-couplet-typo-006 | aiytahthin neengith thelindharkku vaiyaththin vaanam naniya thutaiththu | 353 | no answer |
| roman-couplet-typo-007 | marainhdavai ketkavar raaki arindhaai aiyappaatu illadhe otru | 587 | no answer |
| roman-couplet-typo-008 | valiyil nilaimaiyaan valluruvam petram puliyidohl porththumeyn thatru | 273 | no answer |
| roman-couplet-typo-009 | inmai itumpai irandhudheer vaamennum vamnaiyin vapaatta thil | 1063 | no answer |
| roman-couplet-typo-010 | ullampondru ulvazhcih chelkripin vellaneer neendhala mannoen kan | 1170 | no answer |
| roman-couplet-typo-011 | thozhudhakai yullum pataiyotugum onnaar azhudhakan neerum anaithhu | 828 | no answer |
| roman-couplet-typo-012 | atram maraikkum perumai siruamidhaan kutrme koori vitum | 980 | no answer |
| roman-couplet-typo-013 | eporul yaaraarvaaik ketpinum apporul meypporul kaanpa tharivu | 423 | no answer |
| roman-couplet-typo-014 | variyaarkkondru eevadhe eekaimar rellaam kuriyedhippai neera thutiththu | 221 | no answer |
| roman-couplet-typo-015 | iraththalin innaadhu mandra nirappiya thaame thaiar unal | 229 | no answer |
| roman-couplet-typo-016 | vaanikam seyvarakku vaanikam penip piravum thamaol seyin | 120 | no answer |
| roman-couplet-typo-017 | vetpana solli vianiyila egnngaandrum ketpinum sollaa vital | 697 | no answer |
| roman-couplet-typo-018 | ivaralum maanprandha maanmaum maanaa uvakaiyum edham iraikku | 432 | no answer |
| roman-couplet-typo-019 | eriyaal sutappatinum uyvuntaam uyyaar peiyaarp pizhiaththozhuku vaar | 896 | no answer |
| roman-couplet-typo-020 | yaarinum kaadhalam endrneaa ootinaal yaarinum yarinum endru | 1314 | no answer |
| roman-couplet-typo-021 | irappe purindha thohzitraam sirappundhaan seeral laavrkan patin | 977 | no answer |
| roman-couplet-typo-022 | aqkaamai selvathhirku yaadhenin veqkaamai ventum pirankip porul | 178 | no answer |
| roman-couplet-typo-024 | urulaayam ovaadhu koorin porlaayam pooip purme patum | 933 | no answer |
| roman-couplet-typo-025 | niraiariyar manaliyar ennaadhu kaamam maraiyirandhu manru patum | 1138 | no answer |
| roman-couplet-typo-026 | amaraaththu vaknannar polath thamarakaththum aatruvaar metre porai | 1027 | no answer |
| roman-couplet-typo-027 | mudhallaarkku oodhiya millai madhalaiyanjjch aarpilaark killai nilai | 449 | no answer |
| roman-couplet-typo-028 | patruka patratraan patriani apatraip patruka patru vitarku | 350 | no answer |
| roman-couplet-typo-029 | karuam sidhaiyaamal knnota vallaarkku urimai utaiththiv vulaku | 578 | no answer |
| roman-couplet-typo-030 | achcha mutaiyaarkku aanillai aangillai pochchaap putayiaarkku nanku | 534 | no answer |
| roman-couplet-typo-031 | kulanjutum kolkai pizhaippin naalnjutum naaninmai nnidrak katai | 1019 | no answer |
| roman-couplet-typo-032 | poipatum ondro pnuaipoonum kaiyariyaap pedhai vinamier kolin | 836 | no answer |
| roman-couplet-typo-034 | kalandhunarhtthum kaadhalark kanaar pulandhunaraai poikkaaivu kaaidhien nenju | 1246 | no answer |
| roman-couplet-typo-035 | setarvar pinseral venti alththaro etrennai utra thuyar | 1256 | no answer |
| roman-couplet-typo-036 | vizhaidhkaiyaan venti irupar kezhudhakaiyaar kelaadhu nattaar seyin | 804 | no answer |
| roman-couplet-typo-037 | viththum italventum kollo virundhompi mihchil misavaan pulam | 85 | no answer |
| roman-couplet-typo-038 | enpoula vaakach chelachchollith thaanpirrvaai nunporul kaanpa tharivu | 424 | no answer |
| roman-couplet-typo-040 | aalvinaiyum aandra arivum enairatin neelvinaiyaal nelum kuti | 1022 | no answer |
| roman-couplet-typo-041 | salapatrich chalpila seyyaarmaa satra kulampatri vaazhdhum en paar | 956 | no answer |
| roman-couplet-typo-043 | seruvanhda pozhdhir siraiseyyaa vendhan veruvnadhu veydhu ketum | 569 | no answer |
| roman-couplet-typo-044 | kaakka poulaa atakkathtahi aakkam adhaninooung killai uyirkku | 122 | no answer |
| roman-couplet-typo-045 | pazhakiya selvamum papum ketukkum kazhakathhtuk kaalai pukin | 937 | no answer |
| roman-couplet-typo-046 | eendra pozhudhin peirdhvuakkum thanmakanaich chaandron enakketta thaai | 69 | no answer |
| roman-couplet-typo-047 | naaanmaai naataamai naarinmai yaadhondrum penaamai pedhai thozhil | 833 | no answer |
| roman-couplet-typo-048 | utraan alavum piniyalaum kaalamum katran karudhich cheyal | 949 | no answer |
| roman-couplet-typo-049 | mikachcheydhu thammellu vaarai nakahchydhu natpinul saappullar paatru | 829 | no answer |
| roman-couplet-typo-050 | akahvaaraith thaangum nilampolath thammai ikazhvaarp poruhtthal thalai | 151 | no answer |
| roman-couplet-typo-051 | katrarindhaar kalvi vilangum kasaarach choldheridhal valaar akaththu | 717 | no answer |
| roman-couplet-typo-052 | veezhnar veezhap patuvarkku amaiyume vaazhunam ennum serukku | 1193 | no answer |
| roman-couplet-typo-053 | ooruni neerniain thatre uakavaam perari vaalan thiru | 215 | no answer |
| roman-couplet-typo-054 | erin uhzaaar uzhavar pualennum vaari valangundrik kaal | 14 | no answer |
| roman-couplet-typo-055 | kondranna innaa seyinum avarseydha onunandru ullak ketum | 109 | no answer |
| roman-couplet-typo-056 | emur rvarinum ezhai thamiyanaip pallaar pakaikol pavan | 873 | no answer |
| roman-couplet-typo-057 | uzhuvaar ulakaththaarku aaniaq thaatraadhu ezhuvaarai ellaam porutthhu | 1032 | no answer |
| roman-couplet-typo-058 | kouppadhu azhukkaruppaan sutram utuppadhooum unpadhoum indrik ketum | 166 | no answer |
| roman-couplet-typo-059 | nakaivakaiya rakaiya natpin pakaivaraal pathhatuththa koti urum | 817 | no answer |
| roman-couplet-typo-060 | naanotu nallaanmai pantutaiyen inruaiyen kaamutraar erum matal | 1133 | no answer |
| roman-couplet-typo-061 | eaiththitpam ey thiyak kannum vinaiththitpam ventaarai ventadhu ulaku | 670 | no answer |
| roman-couplet-typo-062 | atrarakkondru aatraadaan selvam mikanalam petraal thamiyalmooth thatru | 1007 | no answer |
| roman-couplet-typo-063 | avaanepa ellaa uyirkkum enj gnaandrum thavaaap pirappenum viththu | 361 | no answer |
| roman-couplet-typo-064 | gnaalam krudhinung kaikootung kaalam karudhi itathhaar seyin | 484 | no answer |
| roman-couplet-typo-065 | vaannindru uakam vazhangi varudhalaal thanaamizhdham endrunarar paatru | 11 | no answer |
| roman-couplet-typo-066 | yamum ulengol avarnenjatthu ennenjaththu oo ulare avar | 1204 | no answer |
| roman-couplet-typo-067 | ozhukkamum vaaimaiyum nanum im moondum izhukkaar kutippiran thaar | 952 | no answer |
| roman-couplet-typo-068 | ozhukkam utaimai kutimai ihukakm izhindha pirappaai vitum | 133 | no answer |
| roman-couplet-typo-069 | uraaa thaarkkanta kannum avaraich cheraarenach cheriyen nenju | 1292 | no answer |
| roman-couplet-typo-070 | potrin ariyavai potral katuththapin thetrudhal yaakrukm aridhu | 693 | no answer |
| roman-couplet-typo-071 | mikalmveal meypporul kaanaar iklameval innaa arivi navar | 857 | no answer |
| roman-couplet-typo-072 | manaththin amaiyaa thavarai enaihthodrum sollinaal therarpaatru andru | 825 | no answer |
| roman-couplet-typo-073 | thranarindhu solluka sollai aranum porulum adhaniooungu il | 644 | no answer |
| roman-couplet-typo-074 | thottaniath thoorum manarkeni maandharkkuk katraniath thoorum arivu | 396 | no answer |
| roman-couplet-typo-075 | neerindru aamyiaadhu ulakenin yaaryaarkkum vaanindru amaiyaadhu ozhukku | 20 | no answer |
| roman-couplet-typo-076 | praiyinum aakaavaam paalalla uythtuch choriyinum pokaa thama | 376 | no answer |
| roman-couplet-typo-077 | anangukol aaimayil kollo kanaguzhai maaharkol maalum en nenju | 1081 | no answer |
| roman-couplet-typo-078 | ulakam thazheeiya thotpam malradhalum koompalum illa tharvu | 425 | no answer |
| roman-couplet-typo-079 | nnjin thuravaar thurandhaarpol vanjiththu vaazhaarin vankanaar il | 276 | no answer |
| roman-couplet-typo-080 | ooti irundhemaath thumminaar yaamdhammai neetuaazh kepaak karindhu | 1312 | no answer |
| roman-couplet-typo-081 | vakaimaanta vaazkkaiyum vaanporulum ennaam thakiamaanta thakkaar serin | 897 | no answer |
| roman-couplet-typo-082 | knaikotidhu yazhkotu sevvidhuaang kanna vinaipatu paalaal kolal | 279 | no answer |
| roman-couplet-typo-083 | payandhookkaar seydha udhvai nayandhookikn nanmai katalin peridhu | 103 | no answer |
| roman-couplet-typo-084 | aayum arivinar allaarkku ananepna maaya makalir muyakku | 918 | no answer |
| roman-couplet-typo-085 | akanamarndhu seyyaal uraiyum mukanmaarndhu nalvirunhu ompuvaan il | 84 | no answer |
| roman-couplet-typo-086 | piranporulaal pettohzukum pedhaimai gnaaaththu aramporul kantaarkan il | 141 | no answer |
| roman-couplet-typo-087 | pataiukti koozhamaichchu natparan aarum utiyaan arasarul eru | 381 | no answer |
| roman-couplet-typo-088 | urannasaii ullam thunayaakach chendraar varanlasaii innum ulen | 1263 | no answer |
| roman-couplet-typo-089 | enaiththonrau inidhekaan kaamamdhaam vezhvaar ninaippa varuvadhondru el | 1202 | no answer |
| roman-couplet-typo-090 | thoinokki mendhloum nokki atinokki aqdhaan tavalsey thadhu | 1279 | no answer |
| roman-couplet-typo-091 | urtanoi nondral uyirkkurukan seyyaamai atre tahvaththir kuru | 261 | no answer |
| roman-couplet-typo-092 | ikalaanaam innaadha elaam nakalaanam nannayam ennum serukku | 860 | no answer |
| roman-couplet-typo-093 | inmaiyin innadhu utaiami muraiseyyaa mannavan korkeezhp patin | 558 | no answer |
| roman-couplet-typo-094 | moppak kuzhaiyum ainchcham mukandirindhu nokkak kuzhaiyum virundhu | 90 | no answer |
| roman-couplet-typo-095 | uppamain thatraal puavi adhusiridhu mkkatraal neela vital | 1302 | no answer |
| roman-couplet-typo-096 | araneneum inpamum eenum thiranarindhu theedihndri vandha porul | 754 | no answer |
| roman-couplet-typo-097 | nalaththakai nallavarkku eer pluaththakai pooanna kannar akaththu | 1305 | no answer |
| roman-couplet-typo-098 | punkannai vaazhi marulmalaai emkelpol vankanna thnin thunai | 1222 | no answer |
| roman-couplet-typo-101 | edrum oruvudhal ventum pukazhotu nandri payaaa vinai | 652 | no answer |
| roman-couplet-typo-102 | pakalaudhip patraa seyinum ikalkarudhi innaasey yaamai thalai | 852 | no answer |
| roman-couplet-typo-103 | arivinul ellaan thalaiyepna theeya seruvaarkkum seyyaa vtal | 203 | no answer |
| roman-couplet-typo-104 | uzhudhuntu vaazhvaare vazahvaarmar rellaam thozhudhuntu pisel pavar | 1033 | no answer |
| roman-couplet-typo-105 | arathtirke anpusar penpa ariyaar maraththirkum aqdhe thunai | 76 | no answer |
| roman-couplet-typo-106 | mayinreeppin vaahaak kavarimaa annaar uyirneeppar maanam varin | 969 | no answer |
| roman-couplet-typo-107 | karapitumpai yillaaraik kaanin niarppitumpai ellaam orungu ketum | 1056 | no answer |
| roman-couplet-typo-108 | paruvahtthotu otta ozhukal thiruvinaith theeraamai aarkkung kyiru | 482 | no answer |
| roman-couplet-typo-109 | viusmpin thuliveezhin allaalmar range pasumpul thalaikaanpu aridhu | 16 | no answer |
| roman-couplet-typo-110 | sidaivitaththu olkaar uravor pudhaiyamipr pattuppaa toondrung kaliru | 597 | no answer |
| roman-couplet-typo-111 | pakainatpaak kontozhukum panputai yalaan thkaimaikkan thangitru ulaku | 874 | no answer |
| roman-couplet-typo-112 | nayandhavarkku nalakamai nerndhen pasandhaven pnpiyaarkku uraikko pira | 1181 | no answer |
| roman-couplet-typo-113 | ulakaththotu otta ozhukal palakatrum kallar airvilaa thaar | 140 | no answer |
| roman-couplet-typo-114 | kundrin aaniyarum kundruvar kundruva kundri anaiya seyin | 965 | no answer |
| roman-couplet-typo-115 | utaimaiyul imnai virundhompal ompaa matamai matavaaran untu | 89 | no answer |
| roman-couplet-typo-116 | naanum marandehn aavrmarak kallaaen maanaa matanenjir pattu | 1297 | no answer |
| roman-couplet-typo-117 | inmaiyin innadhadhu yaadhenin inmaiyin inmaiye inaa thadhu | 1041 | no answer |
| roman-couplet-typo-118 | kutidhazheeik kolochchum maanila manan atidhazhei nirkum ulaku | 544 | no answer |
| roman-couplet-typo-119 | kallaa thaarin kataiyenpa katrarindhum nalaa ravaiyanju vaar | 729 | no answer |
| roman-couplet-typo-120 | illaarai ellaarum eluvar selvarai ellaaurm seyvar sirappu | 752 | no answer |
| roman-couplet-typo-122 | penniaal penmai utaiththenpa kaninaal kaamanoi solli iravu | 1280 | no answer |
| roman-couplet-typo-123 | naththmapol ketum ulahdaakum saakkaatum viththakark kallaal aridhu | 235 | no answer |
| roman-couplet-typo-124 | pasakkaman pattaangen meni nayappiththaar naninlaiyar aaar enin | 1189 | no answer |
| roman-couplet-typo-125 | vaithhtanvaai saandra perumporul aqdhunnaan seththaan seyakkitandhadhu il | 1001 | no answer |
| roman-couplet-typo-126 | setraarpin sellaap perundhakiamai kaamanoi utraar arivadhondru anru | 1255 | no answer |
| roman-couplet-typo-127 | mananalam nankutiya raayinum saandrorkku inanlaam emaap putaiththu | 458 | no answer |
| roman-couplet-typo-128 | arivilaan nenjuvandhu eedhal piridhiyaadhum illai preuvaan thaam | 842 | no answer |
| roman-couplet-typo-129 | yaannkokum kaalai nilnnokkum nokkaakkaal thaannokki mella nakum | 1094 | no answer |
| roman-couplet-typo-131 | nakuhdar poruttandru nattal mikudhikkan mrsenaru itiththar poruttu | 784 | no answer |
| roman-couplet-typo-132 | evva thuraivadhu ulkam ulakaththotu avva thuraiva tarivu | 426 | no answer |
| roman-couplet-typo-133 | thinaropruttaal kollaadhu ulakein yaarum vilaipporuttaal oondraruvaa ril | 256 | no answer |
| roman-couplet-typo-134 | pukazhpurndha illilorkku illai ikazhvaarmun erupol peetu ntaai | 59 | no answer |
| roman-couplet-typo-137 | utranoi neeki uraaamai mrukaakkum petriyaarp penik kolal | 442 | no answer |
| roman-couplet-typo-138 | thakkaar thakavilar enpadhu avaravar ehchaththaar kaaanp patum | 114 | no answer |
| roman-couplet-typo-139 | vasayiozhiya vaazhvaare vaazhvaar isaiyozhiya vaazhvaare vaazaa thavar | 240 | no answer |
| roman-couplet-typo-140 | porivaayil aindhavtihtaan poidheer ozhukka nerinindraar neetuvaazh vaar | 6 | no answer |
| roman-couplet-typo-141 | nanavinaal nalkaak kotiyaar kanavanaal enemmip pezhip padhu | 1217 | no answer |
| roman-couplet-typo-143 | oliyaarmun olliya raadhal veilyaarmun vaasudhai vannam kolal | 714 | no answer |
| roman-couplet-typo-144 | thuppin evaanaar mankol thuyarvaravu natpinul aatru pavar | 1165 | no answer |
| roman-couplet-typo-145 | sirappotu poosanai sellaadhu vaanam vraakkumel vanorkkum eentu | 18 | no answer |
| roman-couplet-typo-146 | anpilaar ellam thamakkuriyar anputaiyaar epnum uriyar pirarkku | 72 | no answer |
| roman-couplet-typo-147 | maruvuka maasatraar kenmaion retthhum oruvuka oppilaar natpu | 800 | no answer |
| roman-couplet-typo-148 | kaadhalar ilvazhi maalai klaikkalaththu edhiar pola varum | 1224 | no answer |
| roman-couplet-typo-149 | maalaiyo allai mannadhaar uyirunnum velainee vazhi pozhudhu | 1221 | no answer |
| roman-couplet-typo-150 | marapin evanaavan mrakol marappariyen ullinum ullam sutum | 1207 | no answer |
| roman-couplet-typo-151 | enaiththaanum nallavai ketka aaiththaanum aandra peruami tharum | 416 | no answer |
| roman-couplet-typo-152 | thuriavan thurandhamai thotraakol munkai iraiiravaa nindra valai | 1157 | no answer |
| roman-couplet-typo-153 | illadhen illaval maanpaaal ulladhen illaval maanaak katai | 53 | no answer |
| roman-couplet-typo-154 | azhavdhooum aavadhooum aaki vazhipayakkum oodhiyamum soozhndhu seyal | 461 | no answer |
| roman-couplet-typo-155 | patiyutaiyaar patramaindhak kanunm matiyutaiyar maanpayan eydhal aridhu | 606 | no answer |
| roman-couplet-typo-156 | iliththakka innaa seyiunm kalithtaarkkuk kallatre kalvanin maarpu | 1288 | no answer |
| roman-couplet-typo-157 | udhavi varaiththandru udhavi udahvi syeappattaar saalpin varaiththu | 105 | no answer |
| roman-couplet-typo-158 | urinnattu arionruum oppilaar kenmai pernium izhappinum en | 812 | no answer |
| roman-couplet-typo-159 | kamam enavondro kannnidren nenjaththai yaamaththum aalum thozhil | 1252 | no answer |
| roman-couplet-typo-160 | soozhvaarkan naaka ozhukalaan mannavan sozhvaaraik soozhndhu kloal | 445 | no answer |
| roman-couplet-typo-161 | seyka porulaich cherunar serkukaukkum eqkadhanir kooriya thil | 759 | no answer |
| roman-couplet-typo-162 | aranialan ilvaazhvaan enpaan piraniyalaal penmai nayavaa thavan | 147 | no answer |
| roman-couplet-typo-163 | anihchamum annaththin thooivyum maadhar atikku nerunjip pazham | 1120 | no answer |
| roman-couplet-typo-164 | sinamennum serndhaaraik kolli inamennum emap pnuiyaich chutum | 306 | no answer |
| roman-couplet-typo-165 | mkinum kuraiiynum noiseyyum noolor valimudhalaa enniya moondru | 941 | no answer |
| roman-couplet-typo-166 | seyarkai aindhak kataiththum ulakaththu iyarkai arindhu syeal | 637 | no answer |
| roman-couplet-typo-167 | aruvaai nirainha avimradhikkup pola maruvunto maadhar mukaththu | 1117 | no answer |
| roman-couplet-typo-168 | punachchi pazhakudhal ventaa unarchchidaan natpaang kizhamai tharum | 785 | no answer |
| roman-couplet-typo-169 | purangorip poiththuyir vaazhdalin saadhal arangootrum aakkath tharum | 183 | no answer |
| roman-couplet-typo-170 | ketil vizhuchchevam kalvi yourvarku maatalla matrai yavai | 400 | no answer |
| roman-couplet-typo-171 | azhukkaaru enaoru paavi thiruchchetruth teeyuzhi utyhthu vitum | 168 | no answer |
| roman-couplet-typo-172 | arkaa iyaplitruch chelvam adhupetraal arkpa aange seyal | 333 | no answer |
| roman-couplet-typo-173 | kavvaiyaal kavvidhu kaamam adhuvindrel thvavennum thanmai izandhu | 1144 | no answer |
| roman-couplet-typo-174 | yaakaavaa raayinum naakaakka kaavaakkal soakappar sollizhukkup pattu | 127 | no answer |
| roman-couplet-typo-175 | ketuvaaka vaiyaadhu ulakam natuvaka nandrkkan thangiyaan thaazhvu | 117 | no answer |
| roman-couplet-typo-176 | avaaillaark killaakun thunpam aqdhuntel thaavaahu menmel varum | 368 | no answer |
| roman-couplet-typo-177 | patratra kanne pirappaurkkum matru nilaiaamai kaanap patum | 349 | no answer |
| roman-couplet-typo-178 | thandhunai indraal pakaiyirantal thaanoruvan indhuaniyaak kolkavatrin ondru | 875 | no answer |
| roman-couplet-typo-179 | katrukkan anjaan slachhollik kaalaththaal thakkadhu arivadhaam thoodhu | 686 | no answer |
| roman-couplet-typo-180 | katrila nayinung ketka aqdhoruarku orkaththin ootraan thunai | 414 | no answer |
| roman-couplet-typo-181 | ketpinung kelaath thakaiyave kelviyaal thotakp pataaha sevi | 418 | no answer |
| roman-couplet-typo-182 | seruvaarkukch chenikaava inpam arivilaa anjum pakaivarp perin | 869 | no answer |
| roman-couplet-typo-183 | thuniyum pulaviuym illaayin kaamam kaniyum karkkaayum atru | 1306 | no answer |
| roman-couplet-typo-184 | panivutaiyan insolan aadahl oruvrku aniyalla matrup pira | 95 | no answer |
| roman-couplet-typo-185 | yaadhanin yaadhanin neengiyaan nodhal adanin adhanin ian | 341 | no answer |
| roman-couplet-typo-186 | poruththal irapinai ednrum adhanai maraththal adhaninum nandru | 152 | no answer |
| roman-couplet-typo-187 | therindha inaththotu thernhennich cheyvaarkku arumporul yadhondrum il | 462 | no answer |
| roman-couplet-typo-188 | pazhaiyam eankkarudhip panpalla seyyum kezhudhakiamai ketu tharum | 700 | no answer |
| roman-couplet-typo-189 | anutru amarndha vazhakkenpa vayiakaththu inputraar eydhum sirappu | 75 | no answer |
| roman-couplet-typo-190 | keungaalaik kaiivtuvaar kenmai atungaalai ullinum ullanj chutum | 799 | no answer |
| roman-couplet-typo-191 | mazhiththalum neettalum ventaa ulakam pazhithtahdhu ozhiththu viitn | 280 | no answer |
| roman-couplet-typo-193 | kalavarkkuth thallum uyirilai kalvaarkkuth thallaadhu puththe lulaku | 290 | no answer |
| roman-couplet-typo-194 | murnaserndha moimpi navarkkum aranserndaam aakkam palavun tharum | 492 | no answer |
| roman-couplet-typo-195 | kuannalam sandror nalane piranalam ennalaththu ulladhooum andru | 982 | no answer |
| roman-couplet-typo-196 | makandhandhaikku aatrum udhavi ivandhandhai enortaan kol enum sol | 70 | no answer |
| roman-couplet-typo-197 | sutachchutarum ponpol olivitum thunpanjjch utachchuta norkir paavrku | 267 | no answer |
| roman-couplet-typo-198 | iyaplaakum nonpirkondru inmai utaimai mayalaakum matrum peayrththu | 344 | no answer |
| roman-couplet-typo-199 | oppuravi nalvarum ketenin aqdhourvan vitrukkol thakka thutaiththu | 220 | no answer |

## Every wrong answer of pg_tamil to an absent line

| Id | Query | Kural given |
| --- | --- | --- |
| roman-absent-163 | perkkuthal yaarkkum arithu | 693, line 2 |
| roman-absent-172 | kondranna innaa seyinum siriyaarmel | 109, line 1 |

## Follow-up

| Whole kurals in Tanglish that pg_tamil did not put first | 46 |
| --- | --- |
| The right kural was among the lines it fetched | 46 |
| Each of the two lines finds the kural when searched alone | 44 |
| Found after writing `i` as `y` where it stands for ய் | 19 |

## Details

Intervals are 95%. "Song" means a whole kural here. Hit rates use Wilson intervals. MRR, recall and differences resample kurals. "Cross-line Hit@5" also needs both lines of the kural listed as support. The strongest baseline is the best of A to C on the first metric shown, picked after the run.

### Tamil, one full line

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| B | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| C | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| D | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| exact | Hit@5 | D − A | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |
| exact | Hit@1 | D − A | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tamil, two words from a line

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| B | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 98.7% [97.1, 100.0] |
| C | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| D | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| partial | Hit@5 | D − A | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |
| partial | Hit@1 | D − A | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tamil, a line without its spaces

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| B | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| C | 200 | 99.5% [97.2, 99.9] | 100.0% [98.1, 100.0] | 0.998 [0.992, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| D | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| spacing | Hit@5 | D − A | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |
| spacing | Hit@1 | D − A | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tamil, a line with one confused letter (ர/ற, ல/ள/ழ, ன/ண)

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| B | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| C | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| D | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| typo | Hit@5 | D − C | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |
| typo | Hit@1 | D − C | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tanglish, one full line

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 400 | 0.0% [0.0, 1.0] | 0.0% [0.0, 1.0] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.0] | 0.0% [0.0, 0.0] |
| B | 400 | 0.0% [0.0, 1.0] | 0.0% [0.0, 1.0] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.0] | 0.0% [0.0, 0.0] |
| C | 400 | 93.3% [90.4, 95.3] | 93.8% [90.9, 95.7] | 0.935 [0.910, 0.958] | 93.8% [90.9, 95.7] | 100.0% [100.0, 100.0] |
| D | 400 | 99.8% [98.6, 100.0] | 99.8% [98.6, 100.0] | 0.998 [0.992, 1.000] | 99.8% [98.6, 100.0] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| tanglish | Hit@5 | D − C | 400 | 99.8% | 93.8% | +6.0 [+3.7, +8.5] | 24 / 0 | <0.0001 |
| tanglish | Hit@1 | D − C | 400 | 99.8% | 93.3% | +6.5 [+4.2, +9.0] | 26 / 0 | <0.0001 |

### Tanglish, the first two words of a kural

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| B | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| C | 200 | 88.5% [83.3, 92.2] | 89.0% [83.9, 92.6] | 0.887 [0.843, 0.930] | 89.0% [83.9, 92.6] | 100.0% [100.0, 100.0] |
| D | 200 | 98.0% [95.0, 99.2] | 98.5% [95.7, 99.5] | 0.983 [0.963, 0.998] | 98.5% [95.7, 99.5] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| tanglish | Hit@5 | D − C | 200 | 98.5% | 89.0% | +9.5 [+5.0, +14.0] | 21 / 2 | <0.0001 |
| tanglish | Hit@1 | D − C | 200 | 98.0% | 88.5% | +9.5 [+5.0, +14.0] | 21 / 2 | <0.0001 |

### Tanglish, a line with one letter missing or swapped

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| B | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| C | 200 | 86.5% [81.1, 90.6] | 86.5% [81.1, 90.6] | 0.865 [0.815, 0.911] | 86.5% [81.1, 90.6] | 100.0% [100.0, 100.0] |
| D | 200 | 96.5% [93.0, 98.3] | 96.5% [93.0, 98.3] | 0.965 [0.937, 0.990] | 96.5% [93.0, 98.3] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| typo | Hit@5 | D − C | 200 | 96.5% | 86.5% | +10.0 [+5.0, +15.2] | 25 / 5 | 0.0003 |
| typo | Hit@1 | D − C | 200 | 96.5% | 86.5% | +10.0 [+5.0, +15.2] | 25 / 5 | 0.0003 |

### Tamil, the whole kural

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall | Cross-line Hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| B | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| C | 200 | — | — | — | 100.0% [98.1, 100.0] | — | 14.0% [9.9, 19.5] |
| D | 200 | — | — | — | 100.0% [98.1, 100.0] | — | 100.0% [98.1, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cross_line | Cross-line Hit@5 | D − C | 200 | 100.0% | 14.0% | +86.0 [+81.0, +90.5] | 172 / 0 | <0.0001 |
| cross_line | Song Hit@5 | D − C | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tanglish, the whole kural

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall | Cross-line Hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| B | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| C | 200 | — | — | — | 48.0% [41.2, 54.9] | — | 4.0% [2.0, 7.7] |
| D | 200 | — | — | — | 77.0% [70.7, 82.3] | — | 77.0% [70.7, 82.3] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cross_line | Cross-line Hit@5 | D − C | 200 | 77.0% | 4.0% | +73.0 [+67.0, +79.0] | 146 / 0 | <0.0001 |
| cross_line | Song Hit@5 | D − C | 200 | 77.0% | 48.0% | +29.0 [+21.0, +37.0] | 71 / 13 | <0.0001 |

### Tamil, a line of another work (Nālaṭiyār)

| System | n | False-confident rate |
| --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] |
| B | 200 | 0.0% [0.0, 1.9] |
| C | 200 | 6.0% [3.5, 10.2] |
| D | 200 | 0.0% [0.0, 1.9] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| negative | False-confident rate | D − A | 200 | 0.0% | 0.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tanglish, a line of another work (Nālaṭiyār)

| System | n | False-confident rate |
| --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] |
| B | 200 | 0.0% [0.0, 1.9] |
| C | 200 | 2.0% [0.8, 5.0] |
| D | 200 | 1.0% [0.3, 3.6] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| negative | False-confident rate | D − A | 200 | 1.0% | 0.0% | +1.0 [+0.0, +2.5] | 2 / 0 | 0.5000 |

### Tanglish, the whole kural with two typing mistakes

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall | Cross-line Hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| B | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| C | 200 | — | — | — | 30.0% [24.1, 36.7] | — | 1.5% [0.5, 4.3] |
| D | 200 | — | — | — | 6.5% [3.8, 10.8] | — | 6.5% [3.8, 10.8] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cross_line | Cross-line Hit@5 | D − C | 200 | 6.5% | 1.5% | +5.0 [+1.5, +8.5] | 12 / 2 | 0.0129 |
| cross_line | Song Hit@5 | D − C | 200 | 6.5% | 30.0% | −23.5 [−30.5, −16.5] | 8 / 55 | <0.0001 |

### Tanglish, two lines in a row of another work (Nālaṭiyār)

| System | n | False-confident rate |
| --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] |
| B | 200 | 0.0% [0.0, 1.9] |
| C | 200 | 0.0% [0.0, 1.9] |
| D | 200 | 0.0% [0.0, 1.9] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| negative | False-confident rate | D − A | 200 | 0.0% | 0.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

## Environment

    {
      "round": 2,
      "postgres": "17.12 (Debian 17.12-1.pgdg13+1)",
      "node": "v24.21.0",
      "cpu": "Apple M5 Pro",
      "source_sha256": "9de270a32ade1caa86e9524bc25ee75558ae13b626b7cd8f1a4fdbe57e2ede32",
      "queries_sha256": "acfcfd8792dc5944dea84efb0120a537631475fab3fa26e509f3e52045c9a768",
      "bundle_sha256": "173a30b6ec4ec96ce04b687145e9b0869fa7329a21a9934552dd0f3b7b1da788",
      "wasm_sha256": "dc8366adf78ae969517239da35b74ae6a011a56ca124adc7dfe95b1b68172104"
    }

## The PostgreSQL extension

Not run. It needs `PG_TAMIL_PGRX_URL`.
