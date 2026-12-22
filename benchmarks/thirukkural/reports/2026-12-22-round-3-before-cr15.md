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
| Tamil, a line without its spaces | 200 | 100.0% | 0.0% | 100.0% | **100.0%** |
| Tamil, a line with one confused letter (ர/ற, ல/ள/ழ, ன/ண) | 200 | 0.0% | 0.0% | 100.0% | **99.5%** |
| Tanglish, one full line | 400 | 0.0% | 0.0% | 92.5% | **99.8%** |
| Tanglish, the first two words of a kural | 200 | 0.0% | 0.0% | 92.0% | **99.5%** |
| Tanglish, a line with one letter missing or swapped | 200 | 0.0% | 0.0% | 83.0% | **95.0%** |
| Tamil, the whole kural | 200 | 0.0% | 0.0% | 100.0% | **100.0%** |
| Tanglish, the whole kural | 200 | 0.0% | 0.0% | 51.5% | **87.0%** |
| Tanglish, the whole kural with two typing mistakes | 200 | 0.0% | 0.0% | 29.5% | **6.0%** |

## Right answer in the top five

| Query | n | A | B | C | D |
| --- | --- | --- | --- | --- | --- |
| Tamil, one full line | 200 | 100.0% | 100.0% | 100.0% | **100.0%** |
| Tamil, two words from a line | 200 | 100.0% | 100.0% | 100.0% | **100.0%** |
| Tamil, a line without its spaces | 200 | 100.0% | 0.0% | 100.0% | **100.0%** |
| Tamil, a line with one confused letter (ர/ற, ல/ள/ழ, ன/ண) | 200 | 0.0% | 0.0% | 100.0% | **99.5%** |
| Tanglish, one full line | 400 | 0.0% | 0.0% | 92.8% | **100.0%** |
| Tanglish, the first two words of a kural | 200 | 0.0% | 0.0% | 93.0% | **99.5%** |
| Tanglish, a line with one letter missing or swapped | 200 | 0.0% | 0.0% | 84.0% | **95.0%** |
| Tamil, the whole kural | 200 | 0.0% | 0.0% | 100.0% | **100.0%** |
| Tanglish, the whole kural | 200 | 0.0% | 0.0% | 51.5% | **87.0%** |
| Tanglish, the whole kural with two typing mistakes | 200 | 0.0% | 0.0% | 29.5% | **6.0%** |

## Wrong answer to a text that is not there

Lower is better.

| Query | n | A | B | C | D |
| --- | --- | --- | --- | --- | --- |
| Tamil, a line of another work (Nālaṭiyār) | 200 | 0.0% | 0.0% | 5.5% | **0.5%** |
| Tanglish, a line of another work (Nālaṭiyār) | 200 | 0.0% | 0.0% | 0.5% | **0.0%** |
| Tanglish, two neighbouring lines of another work (Nālaṭiyār) | 200 | 0.0% | 0.0% | 0.0% | **0.0%** |
| Tanglish, the first line of one kural and the second of another | 200 | 0.0% | 0.0% | 41.0% | **0.0%** |

## Time per search

One search at a time, all sets together, after 150 untimed warm-up queries spread over the sets. The runs follow each other, so small differences mean little.

| Run | p50 ms | p95 ms |
| --- | --- | --- |
| A | 7.8 | 8.5 |
| B | 2.9 | 3.0 |
| C | 3.4 | 4.9 |
| D | 6.6 | 15.4 |

## Every miss of pg_tamil

| Id | Query | Right kural | Found |
| --- | --- | --- | --- |
| tamil-typo-116 | ஏதில ஏதிலார் நூழ் | 440 | no answer |
| roman-line-113 | ezhumaiyum emaap putaiththu | 126 | 2nd |
| roman-opening-141 | viyavarka egngnaandrum | 439 | no answer |
| roman-typo-016 | oorvaar kelavai eruvaaka annaisol | 1147 | no answer |
| roman-typo-017 | vitirsutal aaturmo thee | 1159 | no answer |
| roman-typo-033 | neeraaka neeumin noi | 1147 | no answer |
| roman-typo-035 | mallanmaa gnaalang kri | 245 | no answer |
| roman-typo-050 | inmaiyul inmai virundhroaal vanmaiyul | 153 | no answer |
| roman-typo-094 | katraan kaurdhich cheyal | 949 | no answer |
| roman-typo-140 | sollaa thiurkkap perin | 403 | no answer |
| roman-typo-142 | atardhu potri unin | 942 | no answer |
| roman-typo-163 | kundri anaiya seiyn | 965 | no answer |
| roman-typo-180 | enai irantum ourngu | 760 | no answer |
| roman-couplet-011 | anpin vazhiyadhu uyirnilai aqdhilaarkku enpudhol porththa utampu | 80 | no answer |
| roman-couplet-021 | onnudhar koo utaindhadhe gnaatpinul nannaarum utkumen peetu | 1088 | no answer |
| roman-couplet-037 | purangoorip poiththuyir vaazhdhalin saadhal arangootrum aakkath tharum | 183 | no answer |
| roman-couplet-056 | urulaayam ovaadhu koorin porulaayam pooip purame patum | 933 | no answer |
| roman-couplet-071 | ootarkan sendrenman thozhi adhumarandhu kootarkan sendradhu en nenju | 1284 | no answer |
| roman-couplet-090 | aakkam izhandhemendru allaavaar ookkam oruvandham kaiththutai yaar | 593 | no answer |
| roman-couplet-091 | nalaththakai nallavarkku eer pulaththakai pooanna kannaar akaththu | 1305 | no answer |
| roman-couplet-102 | aakkam adharvinaaich chellum asaivilaa ookka mutaiyaa nuzhai | 594 | no answer |
| roman-couplet-103 | ellaa vilakkum vilakkalla saandrorkkup poiyaa vilakke vilakku | 299 | no answer |
| roman-couplet-107 | porivaayil aindhaviththaan poidheer ozhukka nerinindraar neetuvaazh vaar | 6 | no answer |
| roman-couplet-108 | poimaiyum vaaimai yitaththa puraidheerndha nanmai payakkum enin | 292 | no answer |
| roman-couplet-113 | azhachcholli alladhu itiththu vazhakkariya vallaarnatapu aaindhu kolal | 795 | no answer |
| roman-couplet-121 | imaiyaarin vaazhinum paatilare illaal amaiyaardhol anju pavar | 906 | no answer |
| roman-couplet-126 | akanamarndhu seyyaal uraiyum mukanamarndhu nalvirundhu ompuvaan il | 84 | no answer |
| roman-couplet-134 | kannum kolachcheri nenje ivaiyennaith thinnum avarkkaanal utru | 1244 | no answer |
| roman-couplet-146 | mikinum kuraiyinum noiseyyum noolor valimudhalaa enniya moondru | 941 | no answer |
| roman-couplet-148 | itippaarai illaadha emaraa mannan ketuppaa rilaanung ketum | 448 | no answer |
| roman-couplet-154 | orumaiyul aamaipol aindhatakkal aatrin ezhumaiyum emaap putaiththu | 126 | no answer |
| roman-couplet-159 | peyalaatraa neerulandha unkan uyalaatraa uyvilnoi enkan niruththu | 1174 | no answer |
| roman-couplet-165 | manaththotu vaaimai mozhiyin thavaththotu thaananjey vaarin thalai | 295 | no answer |
| roman-couplet-174 | akara mudhala ezhuththellaam aadhi pakavan mudhatre ulaku | 1 | no answer |
| roman-couplet-176 | ikaledhir saaindhozhuka vallaarai yaare mikalookkum thanmai yavar | 855 | no answer |
| roman-couplet-182 | thoouymai enpadhu avaavinmai matradhu vaaaimai venta varum | 364 | no answer |
| roman-couplet-183 | ollum vakaiyaan aravinai ovaadhe sellumvaai ellaanj cheyal | 33 | no answer |
| roman-couplet-190 | araththirke anpusaar penpa ariyaar maraththirkum aqdhe thunai | 76 | no answer |
| roman-couplet-195 | noinaati noimudhal naati adhudhanikkum vaainaati vaaippach cheyal | 948 | no answer |
| roman-couplet-typo-001 | keariyaak ketta itaththum valangundraa naatepna naattin thalai | 736 | no answer |
| roman-couplet-typo-002 | thuliyinai gnaalaththirku ertatre vendhan aliyinmai vaazhum uyirkku | 557 | no answer |
| roman-couplet-typo-003 | oo inidhe emakkinnoi seydhkaan thaaam ithapat tadhu | 1176 | no answer |
| roman-couplet-typo-004 | nndraatra lullun thauvruntu avaravar panparin thaatraak katai | 469 | no answer |
| roman-couplet-typo-005 | irappan irappaarai ellaam irappin karappaar iavamnin endru | 1067 | no answer |
| roman-couplet-typo-006 | vizhupupn pataadhanaal ellaam vazhukkinul vaikkumdhan nalai etuththu | 776 | no answer |
| roman-couplet-typo-007 | kaalam karuhdi iruppar kaalngaadhu gnaalam karudhu pavar | 485 | no answer |
| roman-couplet-typo-008 | oumaich cheyalaatrum pedhai ezhumaiyum thaanpuk kazhundhum aaru | 835 | no answer |
| roman-couplet-typo-009 | malarinum mellidhu kaamam silaardhan sevi thalaippatu vaar | 1289 | no answer |
| roman-couplet-typo-010 | vinaipakai endrirantin echcham ninaiyungaal theeeccham polath therum | 674 | no answer |
| roman-couplet-typo-011 | vaaraakkaal tuhnjaa varindhunjaa aaytai aaragnar utrana kan | 1179 | no answer |
| roman-couplet-typo-012 | kaamam uzhandhu varundhinaarkku emam matlallahu illai vali | 1131 | no answer |
| roman-couplet-typo-013 | irulser iruvinaiyum seraa iraivan porluser pukazhpurindhaar maatu | 5 | no answer |
| roman-couplet-typo-014 | siraikaakkum kaappevan seyuym makalir niraikaakkum kaappe thlaai | 57 | no answer |
| roman-couplet-typo-015 | arivru varaaindha kalviim moondran serivutaiyaan selka vinaikku | 684 | no answer |
| roman-couplet-typo-016 | ullak kaliththalum kana makizhdhaulm kallukkil kaamaththir kuntu | 1281 | no answer |
| roman-couplet-typo-017 | thannai unarththnum kaayum pirarkkumneer inneerar aakudihr endru | 1319 | no answer |
| roman-couplet-typo-018 | valatrup purkendra kannum avarsndra naalotrith theyndha viral | 1261 | no answer |
| roman-couplet-typo-019 | nunmaan nuzhaiplam ilaan ezhilnalam manmaan punaipaavai yatru | 407 | no answer |
| roman-couplet-typo-020 | thanandhamai saala arivippa poulm manandhaaal veengiya thol | 1233 | no answer |
| roman-couplet-typo-022 | kaliththariyen enpadhu kaivituka nenajthhtu oliththadhooum aange mikum | 928 | no answer |
| roman-couplet-typo-023 | alavalaa vilaadhaan vaazhkkai kulavlaak kotindri neernirain thatru | 523 | no answer |
| roman-couplet-typo-024 | payanil sol paaraattu vaanai mkaanenal makat padhati yenal | 196 | no answer |
| roman-couplet-typo-025 | uraaa thavarpol solinum seraarasol ollai unaarp patum | 1096 | no answer |
| roman-couplet-typo-026 | palaosllak kaamruvar mandramaa satra silasollal thetraa thavar | 649 | no answer |
| roman-couplet-typo-027 | sollap payanpatuvar saanror karumpuol kollap payanpatum keezh | 1078 | no answer |
| roman-couplet-typo-028 | enaippakai yutraarum uyvar vinappakai veeyaadhu pinsenru atum | 207 | no answer |
| roman-couplet-typo-029 | unnaadhu norpaar peiyar pirarsolum innaachchol norpaarin pin | 160 | no answer |
| roman-couplet-typo-030 | ellin ilivaamendru enni avarhiram ullum uyirkkaadhal neju | 1298 | no answer |
| roman-couplet-typo-031 | aakaaru alavitti thayainng ketillai pokaaru akalaak katai | 478 | no answer |
| roman-couplet-typo-032 | panennaam paatarku iyaipindrel kaennaam kannottam illaaha kan | 573 | no answer |
| roman-couplet-typo-033 | urinuiyr anjaa maravar iraivan serinum seerukndral ilar | 778 | no answer |
| roman-couplet-typo-034 | peraanmai epa tharukanon rutrakkal ooraanmai matradhan eqku | 773 | no answer |
| roman-couplet-typo-035 | kalavinkan kandryia kaadhal vilaivinkan veeyaa vzhumam tharum | 284 | no answer |
| roman-couplet-typo-036 | thenpulathtahar theyvam virundhokkal thaanendraangu aipmulaththaaru ompal thalai | 43 | no answer |
| roman-couplet-typo-037 | anputaimai aandra kutippirththal vendhavaam panputaiami thoodhuraippaan panpu | 681 | no answer |
| roman-couplet-typo-038 | kaamaumm naanum uyirkaavaath thoongumen nonaa utampin akathhu | 1163 | no answer |
| roman-couplet-typo-039 | veeeydhi maantaar vinaiththitpam vendankan ooreydhi ullap patum | 665 | no answer |
| roman-couplet-typo-040 | peyakkanutm nanjun tamaivar naytahthakka naakarikam ventu pavar | 580 | no answer |
| roman-couplet-typo-041 | naanennum nallaal purangotukkum kallenum penaap perugutrath thaarkku | 924 | no answer |
| roman-couplet-typo-042 | veezhnal pataaamai nandratrin aqdhoruvan vaazhnaal vazhiyataikkum kal | 38 | no answer |
| roman-couplet-typo-043 | paniarumpip piadhalkol maalai thuniarupith thunpam valara varum | 1223 | no answer |
| roman-couplet-typo-044 | eaiththaanum egngnandrum yaarkkum manaththaanaam maanaasey yaamai thalai | 317 | no answer |
| roman-couplet-typo-046 | inmai oruvarku ilivanrdu saalpennum thinmai un takaap perin | 988 | no answer |
| roman-couplet-typo-047 | matiyilaa mannavan eydhum atiyalandhaan thaaaya tehlalam orungu | 610 | no answer |
| roman-couplet-typo-048 | vaaimai enappatuvadhu yadhenin yaadhondrum theeai ilaadha solal | 291 | no answer |
| roman-couplet-typo-049 | kaamak kanichchi utaikkum niriyennum naanuththaazh veezhththa kadahvu | 1251 | no answer |
| roman-couplet-typo-051 | kalavennum kaarri vaanmai alavennum aatral purindhaarkanta il | 287 | no answer |
| roman-couplet-typo-052 | thamnenjaththu emmaik katiokntaar naaanarkol emnenjaththu ovaa varal | 1205 | no answer |
| roman-couplet-typo-053 | karppavarkku yaangolikkum kollo irapavar sollaatap poom uyir | 1070 | no answer |
| roman-couplet-typo-054 | kotuppadhooum tuypadhooum illaarkku atukkiya kotiyun taayinum il | 1005 | no answer |
| roman-couplet-typo-055 | vakaiayindhu vallavai vaaisoraar sollin thokaiyarindha thooimai yavar | 721 | no answer |
| roman-couplet-typo-056 | aatruvaar aaral panidhal adhusaandror maatraarai matrum patai | 985 | no answer |
| roman-couplet-typo-057 | pullavaiyul pohcchaandhum sollarka nallaviayul nankusalach chollu vaar | 719 | no answer |
| roman-couplet-typo-058 | kotumpuruvam kotaa maraippin naungagnar seyala manival kan | 1086 | no answer |
| roman-couplet-typo-059 | oozihr peruvali yaavula matorndru soozhinun thaanmun thurum | 380 | no answer |
| roman-couplet-typo-060 | preuavatrul yaamarivadhu illai arivarindha makkatperu alla pira | 61 | no answer |
| roman-couplet-typo-061 | melirundhum melallaar melallar keezhrundhum keehallaar keezhal lavar | 973 | no answer |
| roman-couplet-typo-062 | pinaiyer matanokkum naanum utaiyaatku anyievano edhila tandhu | 1089 | no answer |
| roman-couplet-typo-063 | thotangarka evvinaiyum ellarka mutrum itagnnata pinal ladhu | 491 | no answer |
| roman-couplet-typo-064 | salaththaal porulseydhe maaththal pasuman kalaththulneer peyhdireei yatru | 660 | no answer |
| roman-couplet-typo-065 | irpirandhaar kanneyum inmai iivandha sorpirakkum sorvu thraum | 1044 | no answer |
| roman-couplet-typo-066 | araanrindhu veqkaa arvutaiyaarch cherum thiranarin thaange thiru | 179 | no answer |
| roman-couplet-typo-067 | onrdaa ulakaththu uyarndha pukazhallaal pondraadhu nirpadohn ril | 233 | no answer |
| roman-couplet-typo-068 | pehaimai ondro perungizamai endrunarka nodhakka nattaar seyin | 805 | no answer |
| roman-couplet-typo-069 | uyarvakalam thinami arumain naankin amaivaran endruraikkum nool | 743 | no answer |
| roman-couplet-typo-070 | ompin aaindhaar pirivompal matravar neengin aridhaal puanrvu | 1155 | no answer |
| roman-couplet-typo-072 | manandhooyaark kechchmanan raakum inanhdooyaarkku illainan raakaa vinai | 456 | no answer |
| roman-couplet-typo-073 | kaimmaaru vetaa katappaatu maarimaattu en aatrung kollo ulkau | 211 | no answer |
| roman-couplet-typo-075 | vaanokki vazhum ulakellaam mannvaan kol nokki vaazhung kuti | 542 | no answer |
| roman-couplet-typo-076 | manathtohtu vaaimai mozhiyin thavaththotu thaananjey vaairn thalai | 295 | no answer |
| roman-couplet-typo-077 | porulennum poiyaa vilakkam irualurkkum enniya theyaththuch chendru | 753 | no answer |
| roman-couplet-typo-078 | amaindhaang kozhukaan alvariyaan thannai vyandhaan viraindhu ketum | 474 | no answer |
| roman-couplet-typo-079 | orunaal ezhunaalpol sellumsen sendrar varunaavaiththu engu pavarkku | 1269 | no answer |
| roman-couplet-typo-080 | sitrinam anjum perumai sirumaidahan sutrmaach choozhndhu vitum | 451 | no answer |
| roman-couplet-typo-081 | aangamai vedyhiyak kannum payamindre venhamai villaadha naatu | 740 | no answer |
| roman-couplet-typo-083 | inakn utaiththavar paarval pirivajum punkan utaiththaal punarvu | 1152 | no answer |
| roman-couplet-typo-084 | olva tharivadhu arindhadhan kandhangich chelvaarkkuch chlladhadhu il | 472 | no answer |
| roman-couplet-typo-086 | otal unardhal punardhal ivaikaamam kootiyar petra payan | 1109 | no answer |
| roman-couplet-typo-087 | priarkkinnaa murpakal syeyin thamakku innaa pirpakal thaame varum | 319 | no answer |
| roman-couplet-typo-088 | paaththoon marei yavanaip pasiyennum theeppini tehental aridhu | 227 | no answer |
| roman-couplet-typo-089 | araththinooungu aakkamum ilai adhanai marththalin oongillai ketu | 32 | no answer |
| roman-couplet-typo-091 | payandhookkip papuraikkum panpin makalir naayndhookki nallaa vital | 912 | no answer |
| roman-couplet-typo-092 | nilaimakkal sala utaiththennium thaanai thalaimakkal ilvazhi il | 770 | no answer |
| roman-couplet-typo-093 | kotiyaar kotumaiyin thamakotiya innal netiya kazhiyum iraa | 1169 | no answer |
| roman-couplet-typo-094 | kallaa thvarum naninallar katraramun sollaa thirukkap perin | 403 | no answer |
| roman-couplet-typo-095 | arampolum kormaiya renum marampovlar makkatpanpu illaa thavar | 997 | no answer |
| roman-couplet-typo-096 | patalaatraa paidhal uzhakkum katalatraak kaamanoi seydaen kan | 1175 | no answer |
| roman-couplet-typo-097 | poruaanaam elaamendru eeyaadhu ivarum marulaanaam maanaap pirappu | 1002 | no answer |
| roman-couplet-typo-098 | anparivu thteram avaavinmai innaankum nankutaiyaan katte thleivu | 513 | no answer |
| roman-couplet-typo-099 | kaadhalar thoodhotu vnadha kanavinukku yaadhuey venkol virundhu | 1211 | no answer |
| roman-couplet-typo-100 | mutriyum mutraa therindhum araippatutthhum patrar kariydahu aran | 747 | no answer |
| roman-couplet-typo-102 | arivnmai inmaiyul inai piridhinmai inmaiyaa vaiyaa thulaku | 841 | no answer |
| roman-couplet-typo-103 | ketaventin kelaadhu seyka atalventin aatru pavarkan izukku | 893 | no answer |
| roman-couplet-typo-104 | koozhung kutiyum orungizhakkum kolkotcih chozhaadhu seyyum arasu | 554 | no answer |
| roman-couplet-typo-105 | naannea ondro ariyalam kaamatthhaal peniyaar petpa seyin | 1257 | no answer |
| roman-couplet-typo-106 | iyalpulik kolchchum mannavan naatta pealum vilaiyulum thokku | 545 | no answer |
| roman-couplet-typo-107 | veezhvaarin isnol peraaadhu ulakaththu vaazhvaarin vanaknaar il | 1198 | no answer |
| roman-couplet-typo-108 | uruvukantu ellaamai ventum urulperundherkku achchaani annaar uatihtthu | 667 | no answer |
| roman-couplet-typo-109 | unnaai ventum pulaaal piridhondran punnadhu unarvaarp perin | 257 | no answer |
| roman-couplet-typo-110 | saandravar saandranmai kundrin irunilandhaan thaangaahu manno porai | 990 | no answer |
| roman-couplet-typo-111 | velotu nnidraan ituven radhupolum kootu nindraan iravu | 552 | no answer |
| roman-couplet-typo-112 | thurandhaain thooimai utaiyar irandhaarvaai innaachchol norkir pvaar | 159 | no answer |
| roman-couplet-typo-113 | valpola pakaivarai anjarka anjuka kelpol pakaviar thotarpu | 882 | no answer |
| roman-couplet-typo-114 | utampaatu ilaadhavar vaazhkkai kutngarul paampotu utanurain thartu | 890 | no answer |
| roman-couplet-typo-115 | nallaaru enapatuvadhu yaadhenin yaadhondurm kollaamai soozhum neri | 324 | no answer |
| roman-couplet-typo-116 | iyartalum eettalung kaaththalum kaaththa vakuththlaum valla tharasu | 385 | no answer |
| roman-couplet-typo-117 | naamkaadhal kontaar namakkevan sepavo thaamkadhal kollaak katai | 1195 | no answer |
| roman-couplet-typo-118 | merpirandhaa rayinum kallaadhaar kezhppirandhum katraar anaiththilar paatu | 409 | no answer |
| roman-couplet-typo-119 | thannuyirakku ennaamai thaanarivaan enkolo mannuyirkku inaa seyal | 318 | no answer |
| roman-couplet-typo-120 | arulveqki aatrinkan nindraan porulvqekip polladaha soozhak ketum | 176 | no answer |
| roman-couplet-typo-121 | pakiyakaththup petikai olvaal avaiyaktahthu anju mavankatra nool | 727 | no answer |
| roman-couplet-typo-122 | pukazhndhavai potrich chealventum seyyaadhu ikazhndharkku ezhumaiyum il | 538 | no answer |
| roman-couplet-typo-123 | vahzinokkaan vaaippana seyyaan pazihnokkaan panpilan patraarkku inidhu | 865 | no answer |
| roman-couplet-typo-124 | atremendru allar patupavo pteermendru ompudhal thetraa thavar | 626 | no answer |
| roman-couplet-typo-125 | thavanj cheyvaar thangarumanj cheyvaarmar rallaar avaneyvaar aasaiyut ptatu | 266 | no answer |
| roman-couplet-typo-126 | pakaipaavam achcham pazhiyena nankum ikvaavaam illirappaan kan | 146 | no answer |
| roman-couplet-typo-127 | solalvallan sorivlan ajaan avanai ikalvellal yaarkkum aridhu | 647 | no answer |
| roman-couplet-typo-128 | thamaraakik thatrurandhaar sutram amraaamaik kaaarnam indri varum | 529 | no answer |
| roman-couplet-typo-129 | anpin vizhaiyaar porulvihaiyum aaidhotiaar insol izhukkuth tharum | 911 | no answer |
| roman-couplet-typo-130 | kutiyaanmai yulvandha kurtam oruvan mtiyaanmai maatrak ketum | 609 | no answer |
| roman-couplet-typo-131 | porulaatchi potraadhaarkku illai arulatachi aanillai oondhin pavarkku | 252 | no answer |
| roman-couplet-typo-132 | akanamarndhu eedhalin nanrde mukanaarndhu insolan aakap perin | 92 | no answer |
| roman-couplet-typo-133 | pllaar pakai kolalir paththtuththa theemaiththe nallaar thotarkai vital | 450 | no answer |
| roman-couplet-typo-134 | thaniye irundhu ninaiththakkaal ennaith thiniya iurndhahen nenju | 1296 | no answer |
| roman-couplet-typo-135 | vinaikkan vinaiketal ompal vinaikkurai theerndhaairn theernhandru ulaku | 612 | no answer |
| roman-couplet-typo-136 | vinaivaliyum thanvaliyum maatraan vailyum thunaivaliyum thookich cheyal | 471 | no answer |
| roman-couplet-typo-137 | kollaa nalaththadhu nonmai pirardheemai slolaa nalathhadhu saalpu | 984 | no answer |
| roman-couplet-typo-138 | peahimaiyul ellaam pedhaimai kaadhanmai kaiyalla thankat seyal | 832 | no answer |
| roman-couplet-typo-139 | ootalin tondrum sriudhuni nallali vaatinum paatu perum | 1322 | no answer |
| roman-couplet-typo-140 | kutippirandhu thnakan pazhinaanu vaanaik kotuthhum kolalventum natpu | 794 | no answer |
| roman-couplet-typo-141 | uranenum thottiyaan oraindhum kaappaan varanennum vaippirokr viththu | 24 | no answer |
| roman-couplet-typo-142 | thoouymai enpadhu avaavinmai maradhu vaaaimai venta varum | 364 | no answer |
| roman-couplet-typo-143 | nandrikku viththaakum nallozhukkam theeozhukkam endrum itmpai tharum | 138 | no answer |
| roman-couplet-typo-144 | maraippenman kamaththai yaano kurippidnrith thummalpol thondri vitum | 1253 | no answer |
| roman-couplet-typo-145 | ulluva thellaam uyarvullal matradhu thlalinun thallamai neerththu | 596 | no answer |
| roman-couplet-typo-146 | thoonguka thoonich cheyarpaala thoongarka thoongaadhu seyyum vnai | 672 | no answer |
| roman-couplet-typo-147 | palotu thenkalan thatre panimozhi vaaleyiru oriya neer | 1121 | no answer |
| roman-couplet-typo-148 | kataaak kalitrinmer ktapataam maadhar pataaa mulimel thukil | 1087 | no answer |
| roman-couplet-typo-149 | knnin pasappo paruvaral eydhindre onnudhal seydhadhu kntu | 1240 | no answer |
| roman-couplet-typo-150 | orupozhudhum vaazhvadhu ariyaar karuduhpa ktoiyum alla pala | 337 | no answer |
| roman-couplet-typo-151 | maiyal orvuan kaliththatraal pedhaidhan kayondru utaimai perin | 838 | no answer |
| roman-couplet-typo-153 | nalaaru eninum kolaldheedhu melluakam illeninum eedhale nandru | 222 | no answer |
| roman-couplet-typo-155 | mutiuvm itaiyoorum mutriyaangu eydhum patupayanum paarthhtuch cheyal | 676 | no answer |
| roman-couplet-typo-156 | oruththarkku oruaalai inpam poruththaarkkup pondrun thunaiyum pukazh | 156 | no answer |
| roman-couplet-typo-157 | anpoeeith tharsetru aranokakadhu eettiya onporul kolvaar pirar | 1009 | no answer |
| roman-couplet-typo-158 | allarpattu aatradahu azhudhakan neerandre selvaththiath theykkum patai | 555 | no answer |
| roman-couplet-typo-159 | paruaralum paidhalum kanaankol kaaman oruvarkan nindrozhuku vaan | 1197 | no answer |
| roman-couplet-typo-160 | anpin vazhydahu uyirnilai aqdhilaarkku enpudhol porththa utampu | 80 | no answer |
| roman-couplet-typo-161 | sirumaiyum sellath thuniyum varumaiyum illaaiyn vellum patai | 769 | no answer |
| roman-couplet-typo-162 | thuppura villaar thuvarath thravaamai uppirkum kataikkum kootru | 1050 | no answer |
| roman-couplet-typo-163 | vyiavarka egngnaandrum thannai nayvaarka nandri payavaa vinai | 439 | no answer |
| roman-couplet-typo-164 | ootuhdal kaamaththrku inpam adharkinpam kooti muyangap perin | 1330 | no answer |
| roman-couplet-typo-165 | itaidherindhu nanuknarndhu solluka sollin nataidheirndha nanmai yavar | 712 | no answer |
| roman-couplet-typo-166 | thanakkuvamai ilaadhaan thaaserndhaark kallaal manakkavalai maatral aridhu | 7 | no answer |
| roman-couplet-typo-167 | ipatthul inpam payakkum ikalennum thunpaththul thunpang ketin | 854 | no answer |
| roman-couplet-typo-168 | azhukkatru akandraarum illai aqdhullaar peurkkaththil theerndhaarum il | 170 | no answer |
| roman-couplet-typo-169 | nayanila sollinunj chollkua sandror payanila sollaamai nandru | 197 | no answer |
| roman-couplet-typo-170 | thavamum tahvamutaiyaarkku aakum adhaai aqdhilaar merkol vadhu | 262 | no answer |
| roman-couplet-typo-171 | uruporulum ulku porulumdhan onnaarth theuoprulum vendhan porul | 756 | no answer |
| roman-couplet-typo-172 | nallaatraal naati arulaalka pallaatraal theruim aqdhe thunai | 242 | no answer |
| roman-couplet-typo-173 | porul ketuththup poiemr kolei arulketuththu allal uzhappikkum soodhu | 938 | no answer |
| roman-couplet-typo-174 | manaiyaalai anjum marumayii laalan vinaiyaanmai veeredyha lindru | 904 | no answer |
| roman-couplet-typo-175 | nandraangal nallavaak kaanpavar andaangaal allar patuva thevan | 379 | no answer |
| roman-couplet-typo-176 | seermai sirappotu nengum payainla neermai yutaiyaar solin | 195 | no answer |
| roman-couplet-typo-177 | kuippir kurippunaara vaayin uruppinul enna payaththavo kan | 705 | no answer |
| roman-couplet-typo-178 | ellaikkan nindraar thravaar tholaiitaththum thollaikkan nindraar thotarpu | 806 | no answer |
| roman-couplet-typo-180 | thinaiththunaiyaang kutram varinum panaiththunaiyaak kolvar pazihnanau vaar | 433 | no answer |
| roman-couplet-typo-181 | kunamnaatik kutramum natai avatrul mikainaati mikka klal | 504 | no answer |
| roman-couplet-typo-182 | munnurak kaaaadhu izhukkiyaan thanpizhai pinnooru irangi vtium | 535 | no answer |
| roman-couplet-typo-183 | utpakai anjitthar kaakka ulaiviatththu matpakaiyin maanath therum | 883 | no answer |
| roman-couplet-typo-184 | karuviyum kaalamum seykiayum seyyum aruvinaium maantadhu amaichchu | 631 | no answer |
| roman-couplet-typo-185 | sevyinai seyvaan seyanmurai avvinai ularivaan ullam kolal | 677 | no answer |
| roman-couplet-typo-186 | illaalai anjuvaan anjumar regngnaandrum nallaraku nalla seyal | 905 | no answer |
| roman-couplet-typo-187 | thevar anayiar kayavar avarunhaam mevana seydhozhuka laan | 1073 | no answer |
| roman-couplet-typo-188 | vaukththaan vakuththa vakaiyallaal koti thokuththarkku thuyththal aridhu | 377 | no answer |
| roman-couplet-typo-189 | karaththlum aatrenin noyainoi seydhaarkku uraithhtalum naanuth tharum | 1162 | no answer |
| roman-couplet-typo-190 | aatruvaar aatral ikazaamai potruvaar potrlaul ellaam thalai | 891 | no answer |
| roman-couplet-typo-191 | amizhdhinum aatra inihedham makkal sirukai aalaviya koozh | 64 | no answer |
| roman-couplet-typo-192 | utaiththam valiyariyaar ookkaththin ooki itaikkan mrindhaar palar | 473 | no answer |
| roman-couplet-typo-193 | enaiththunaiar aayinum ennaam thinaitthunaiyum theraan piranil pukal | 144 | no answer |
| roman-couplet-typo-194 | untaarkan alladhu atunaraak kaamampol kantaar mkaizhsedhal indru | 1090 | no answer |
| roman-couplet-typo-195 | pridhinidhu pedhaiyaar kenmai pirivikan peezhai tharuvadhon ril | 839 | no answer |
| roman-couplet-typo-196 | noyellaam noiseydahar melavaam noiseyyaar noyinmai ventu pvar | 320 | no answer |
| roman-couplet-typo-197 | ooti yavrai unraaamai vaatiya valli mudhalarin thatru | 1304 | no answer |
| roman-couplet-typo-198 | pollena aange purameraar kaalampaatrhthu ulverppar olli yavar | 487 | no answer |
| roman-couplet-typo-199 | piriththalum penik kollum pirindhaarp pourththalum valla thamaichchu | 633 | no answer |
| roman-couplet-typo-200 | aatrin vrandhaa varuththam palarnindru potrinum poththup patum | 468 | no answer |

## Every wrong answer of pg_tamil to an absent text

| Id | Query | Kural given |
| --- | --- | --- |
| tamil-absent-132 | கொன்றன்ன இன்னா செயினும் சிறியார்மேல் | 109, line 1 |

## Follow-up

| Whole kurals in Tanglish that pg_tamil did not put first | 26 |
| --- | --- |
| The right kural was among the lines it fetched | 26 |
| Each of the two lines finds the kural when searched alone | 25 |
| Found after writing `i` as `y` where it stands for ய் | 11 |

## Details

Intervals are 95%. "Song" means a whole kural here. Hit rates use Wilson intervals. MRR, recall and differences resample kurals. "Cross-line Hit@5" also needs both lines of the kural listed as support. The strongest baseline is the best of A to C on the first metric shown, picked after the run.

### Tamil, one full line

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
| B | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 99.5% [98.5, 100.0] |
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
| B | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 99.1% [97.7, 100.0] |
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
| C | 200 | 100.0% [98.1, 100.0] | 100.0% [98.1, 100.0] | 1.000 [1.000, 1.000] | 100.0% [98.1, 100.0] | 100.0% [100.0, 100.0] |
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
| D | 200 | 99.5% [97.2, 99.9] | 99.5% [97.2, 99.9] | 0.995 [0.985, 1.000] | 99.5% [97.2, 99.9] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| typo | Hit@5 | D − C | 200 | 99.5% | 100.0% | −0.5 [−1.5, +0.0] | 0 / 1 | 1.0000 |
| typo | Hit@1 | D − C | 200 | 99.5% | 100.0% | −0.5 [−1.5, +0.0] | 0 / 1 | 1.0000 |

### Tanglish, one full line

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 400 | 0.0% [0.0, 1.0] | 0.0% [0.0, 1.0] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.0] | 0.0% [0.0, 0.0] |
| B | 400 | 0.0% [0.0, 1.0] | 0.0% [0.0, 1.0] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.0] | 0.0% [0.0, 0.0] |
| C | 400 | 92.5% [89.5, 94.7] | 92.8% [89.8, 94.9] | 0.926 [0.900, 0.951] | 92.8% [89.8, 94.9] | 100.0% [100.0, 100.0] |
| D | 400 | 99.8% [98.6, 100.0] | 100.0% [99.0, 100.0] | 0.999 [0.996, 1.000] | 100.0% [99.0, 100.0] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| tanglish | Hit@5 | D − C | 400 | 100.0% | 92.8% | +7.2 [+4.8, +9.8] | 29 / 0 | <0.0001 |
| tanglish | Hit@1 | D − C | 400 | 99.8% | 92.5% | +7.2 [+4.8, +9.8] | 29 / 0 | <0.0001 |

### Tanglish, the first two words of a kural

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| B | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| C | 200 | 92.0% [87.4, 95.0] | 93.0% [88.6, 95.8] | 0.925 [0.887, 0.960] | 93.0% [88.6, 95.8] | 100.0% [100.0, 100.0] |
| D | 200 | 99.5% [97.2, 99.9] | 99.5% [97.2, 99.9] | 0.995 [0.985, 1.000] | 99.5% [97.2, 99.9] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| tanglish | Hit@5 | D − C | 200 | 99.5% | 93.0% | +6.5 [+3.5, +10.0] | 13 / 0 | 0.0002 |
| tanglish | Hit@1 | D − C | 200 | 99.5% | 92.0% | +7.5 [+4.0, +11.5] | 15 / 0 | <0.0001 |

### Tanglish, a line with one letter missing or swapped

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall |
| --- | --- | --- | --- | --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| B | 200 | 0.0% [0.0, 1.9] | 0.0% [0.0, 1.9] | 0.000 [0.000, 0.000] | 0.0% [0.0, 1.9] | 0.0% [0.0, 0.0] |
| C | 200 | 83.0% [77.2, 87.6] | 84.0% [78.3, 88.4] | 0.834 [0.783, 0.882] | 84.0% [78.3, 88.4] | 100.0% [100.0, 100.0] |
| D | 200 | 95.0% [91.0, 97.3] | 95.0% [91.0, 97.3] | 0.950 [0.915, 0.980] | 95.0% [91.0, 97.3] | 100.0% [100.0, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| typo | Hit@5 | D − C | 200 | 95.0% | 84.0% | +11.0 [+5.4, +16.7] | 29 / 7 | 0.0003 |
| typo | Hit@1 | D − C | 200 | 95.0% | 83.0% | +12.0 [+6.2, +17.8] | 31 / 7 | 0.0001 |

### Tamil, the whole kural

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall | Cross-line Hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| B | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| C | 200 | — | — | — | 100.0% [98.1, 100.0] | — | 22.5% [17.3, 28.8] |
| D | 200 | — | — | — | 100.0% [98.1, 100.0] | — | 100.0% [98.1, 100.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cross_line | Cross-line Hit@5 | D − C | 200 | 100.0% | 22.5% | +77.5 [+71.5, +83.0] | 155 / 0 | <0.0001 |
| cross_line | Song Hit@5 | D − C | 200 | 100.0% | 100.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tanglish, the whole kural

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall | Cross-line Hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| B | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| C | 200 | — | — | — | 51.5% [44.6, 58.3] | — | 1.5% [0.5, 4.3] |
| D | 200 | — | — | — | 87.0% [81.6, 91.0] | — | 87.0% [81.6, 91.0] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cross_line | Cross-line Hit@5 | D − C | 200 | 87.0% | 1.5% | +85.5 [+80.5, +90.0] | 171 / 0 | <0.0001 |
| cross_line | Song Hit@5 | D − C | 200 | 87.0% | 51.5% | +35.5 [+28.0, +43.5] | 80 / 9 | <0.0001 |

### Tamil, a line of another work (Nālaṭiyār)

| System | n | False-confident rate |
| --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] |
| B | 200 | 0.0% [0.0, 1.9] |
| C | 200 | 5.5% [3.1, 9.6] |
| D | 200 | 0.5% [0.1, 2.8] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| negative | False-confident rate | D − A | 200 | 0.5% | 0.0% | +0.5 [+0.0, +1.5] | 1 / 0 | 1.0000 |

### Tanglish, a line of another work (Nālaṭiyār)

| System | n | False-confident rate |
| --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] |
| B | 200 | 0.0% [0.0, 1.9] |
| C | 200 | 0.5% [0.1, 2.8] |
| D | 200 | 0.0% [0.0, 1.9] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| negative | False-confident rate | D − A | 200 | 0.0% | 0.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

### Tanglish, the whole kural with two typing mistakes

| System | n | Hit@1 | Hit@5 | MRR | Song Hit@5 | Candidate recall | Cross-line Hit@5 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| B | 200 | — | — | — | 0.0% [0.0, 1.9] | — | 0.0% [0.0, 1.9] |
| C | 200 | — | — | — | 29.5% [23.6, 36.2] | — | 1.0% [0.3, 3.6] |
| D | 200 | — | — | — | 6.0% [3.5, 10.2] | — | 6.0% [3.5, 10.2] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| cross_line | Cross-line Hit@5 | D − C | 200 | 6.0% | 1.0% | +5.0 [+1.5, +8.5] | 12 / 2 | 0.0129 |
| cross_line | Song Hit@5 | D − C | 200 | 6.0% | 29.5% | −23.5 [−30.5, −16.5] | 8 / 55 | <0.0001 |

### Tanglish, two neighbouring lines of another work (Nālaṭiyār)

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

### Tanglish, the first line of one kural and the second of another

| System | n | False-confident rate |
| --- | --- | --- |
| A | 200 | 0.0% [0.0, 1.9] |
| B | 200 | 0.0% [0.0, 1.9] |
| C | 200 | 41.0% [34.4, 47.9] |
| D | 200 | 0.0% [0.0, 1.9] |

Against the strongest baseline:

| Category | Metric | Pair | n | First | Second | Difference in points [95% CI] | First only / second only | McNemar p |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| negative | False-confident rate | D − A | 200 | 0.0% | 0.0% | +0.0 [+0.0, +0.0] | 0 / 0 | 1.0000 |

## Environment

    {
      "round": 3,
      "postgres": "17.12 (Debian 17.12-1.pgdg13+1)",
      "node": "v24.21.0",
      "cpu": "Apple M5 Pro",
      "source_sha256": "9de270a32ade1caa86e9524bc25ee75558ae13b626b7cd8f1a4fdbe57e2ede32",
      "queries_sha256": "3dced6d3d6fc50660e23fbcdb3ab210c07211551accb66ba47f96e01781d28e8",
      "bundle_sha256": "173a30b6ec4ec96ce04b687145e9b0869fa7329a21a9934552dd0f3b7b1da788",
      "wasm_sha256": "dc8366adf78ae969517239da35b74ae6a011a56ca124adc7dfe95b1b68172104"
    }

## The PostgreSQL extension

Not run. It needs `PG_TAMIL_PGRX_URL`.
