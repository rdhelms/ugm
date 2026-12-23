// Games that people have published for the Game Boy, the Game Boy Color, the Game Boy Advance and the NES, played on UGM
// and on another emulator, picture for picture.
//
// The games are those that the Homebrew Hub (https://hh.gbdev.io) lists as games, whose entry states a licence that lets
// anyone copy and change them, and whose cartridge is at most 8 MiB: every such game, chosen by nothing else. They are
// fetched at test time from the Homebrew Hub's databases at DATABASE's revisions, each held to its SHA-256, and never
// stored here. A game whose header has the CGB flag (0x143, bit 7) runs on the CGB (machines/cgb), any other Game Boy
// game on the DMG (machines/dmg), and a Game Boy Advance game on machines/gba with Cult-of-GBA's BIOS (MIT licence), and
// with the backup memory that the name in its program states. Of the NES's database, whose entries state licences of games
// less often, they are every game whose entry states one; they run on the NES (machines/nes) with the board that their
// header gives.
//
// Each run powers the console on and presses the buttons of BUTTONS for FRAMES frames. Its result is the SHA-256 of the
// SHA-256 of every picture that the console shows in that time. `seen` is that result as another emulator gives it:
// for the Game Boys SameBoy (https://github.com/LIJI32/SameBoy, Expat licence) at SAMEBOY_REVISION, driven by
// test/homebrew-sameboy-oracle.c, and for the Game Boy Advance and the NES ares (ISC licence) at the revisions of
// checks/gba-ares.ts and checks/nes-ares.ts, driven by test/gba-ares-oracle.cpp and test/nes-ares-oracle.cpp.
// test/homebrew.test.ts builds them and requires that they give exactly these results. The check runs each game on the WebAssembly tier; a game passes when every picture is the same. The unit of
// the result is one game.

import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { elaborate } from '../src/elaborate.ts';
import { sha256 } from '../src/sha256.ts';
import { Session } from '../src/host.ts';
import { wasm } from '../src/wasm.ts';
import { FILES as GAME_BOY_FILES } from './game-boy-test-roms.ts';
import { NES_FILES } from './accuracycoin.ts';
import { FILES as GBA_FILES, root as gbaRoot, type Backup } from './gba-ares.ts';

export const SAMEBOY_REVISION = '5b883465370bc7ad5a3576d26e7cee2ec553d3a0';
export const FRAMES = 600;
export type Console = 'dmg' | 'cgb' | 'gba' | 'nes';

const GAME_BOY_DATABASE = 'https://raw.githubusercontent.com/gbdev/database/d345ef2a03a97ede6977c7130e7055e065afa87d/entries/';
const GBA_DATABASE = 'https://raw.githubusercontent.com/gbadev-org/games/fa2a53895c130c37d4a49533f8f28b559b0618a8/entries/';
const NES_DATABASE = 'https://raw.githubusercontent.com/nesdev-org/homebrew-db/7410c2d3e7cebbea4b4c68fd151c76c4aa46791c/entries/';
const DATABASE: Record<Console, string> = { dmg: GAME_BOY_DATABASE, cgb: GAME_BOY_DATABASE, gba: GBA_DATABASE, nes: NES_DATABASE };
const BIOS = 'https://raw.githubusercontent.com/Cult-of-GBA/BIOS/61158c3ca38e5742425c65ae3d7080c02f59df57/bios.bin';
const BIOS_SHA256 = '5b5178cb8bc10c2a95546c9a72cd59575120d2a3034e900fc772c38c48fc2dd9';

// file: the game's file in its database, whose folder has the game's entry; licence: as the entry states it.
export type Game = { file: string; licence: string; sha256: string; seen: string };
export const GAMES: Record<Console, Game[]> = {
  dmg: [
    { file: '2048gb/2048.gb', licence: 'Zlib', sha256: '3ea2376b15b34bd26b10e6b31d2753bf8b086098dbdb5ee84d9c0f03d66d3d7f',
      seen: 'c9cf4f96e050045a0df8befd38ab7f8a486146b7e7b2bc97ed52229cfe648821' },
    { file: 'airplanz/AIRPLANZ.gb', licence: 'GPL-3.0-only', sha256: '736b821e17f5509d9b0088289977e1232e18338cad923f3e5588300d8622a662',
      seen: 'f1ed253be62c89b6813939c2a7fdcfe02c1c626b6d35f8f26aaa38805707a6bb' },
    { file: 'bit_bang/bit_bang.gb', licence: 'GPL-3.0-or-later', sha256: '2a4e25370cab3fa7b76a7ca630321b585be70aa4030ac776228c0641154c7735',
      seen: 'ca47d14831dcd82c1090e5813705573f9628fa283cac10b34fe7dc765212afbd' },
    { file: 'brekstascat/brekstascat_1_3.gb', licence: 'MIT', sha256: 'e46dc09ce51b0bf3ca5c4539350ab7e2d4ea4d428329540605aa0a978ac3ece8',
      seen: 'e7ba00a6ca3cdbbc5998acc59613a1c645760c218e0c6979fe1fc2ebb817cbb5' },
    { file: 'carazu/carazu.gb', licence: 'GPL-3.0-or-later', sha256: 'eef9dea9ecba15be7b21f3495e8c8bad937a0b2245cac09eec8baf61dfc91fb5',
      seen: '817a7499c3ef83bab95d8a5d1b2fbe94f0814f804bbe75497eccd0ead9b3a1be' },
    { file: 'crystal-lake/CrystalLake.gb', licence: 'Zlib', sha256: '1688e11265c729eecbd26e46c4090dfcdcb79637800b8ca92d6c3170684826c5',
      seen: '8e440e72cd6ce0fa5633a0f89f0013ce62eda6c71e1a3b5de444acd76e63d456' },
    { file: 'dashy-no-witch/DashyHalloween2019.gb', licence: '0BSD', sha256: '102e04c6559afec6d007c1ded5c32c14492a1fa680b86384e3fb8100e189bdf1',
      seen: '6d54edbbf9037eb2abda1f8a8ba44b3631ccaa118293d4024f02f6757165f019' },
    { file: 'domination/domination.gb', licence: 'MIT', sha256: '3e87c6be7de03ecb97690a5dbcffac312344807eaae31ceaec71df9d24c0c133',
      seen: 'c5b20b4762474042131f7fd102b8eca0f83785400f551b9d1a112d3349ee47ce' },
    { file: 'el-dueloroso/ElDueloroso.gb', licence: 'GPL-3.0', sha256: '21b8c78aec985c9c9335db154b186adde9e2aaba32fc7ed76c9cf37cb8ffcf3c',
      seen: '29ae4cacc5eb983320b7fa0a24bb0289504d1156f5ac8ce0aa69dd4893f96b0b' },
    { file: 'game_boy_of_life/life.gb', licence: 'GPL-3.0-or-later', sha256: 'd491f5d18f0fad55e660277210d1a07a7b52b65c480927e5c78f2f70d824895a',
      seen: '39c0405b8f52b77eb85532283d5bf43dbc917296f7d573e93a7ff56e7e8b5693' },
    { file: 'grub-glide/GrubGlide.gb', licence: 'Zlib', sha256: '7cb3d8ae5dd5d042436982f0e78a5daab4d99620eb50adb260cab9b37221b9c0',
      seen: '19376e537bd9444b4e3ecbbff54ca7aab7913fae0d7b346dbc363f18904bf185' },
    { file: 'jp/jp.gb', licence: 'MIT', sha256: '417fa2e7287fb26f27bc90f51e36c3edb7f5a6745654af870b2cb6fa587bdc8a',
      seen: 'e1953ab0664ff81bf08af18662beff0536270b43adb9085437b4a2979bd29b37' },
    { file: 'madpews-battlegrounds/battlegrounds.gb', licence: 'Unlicense', sha256: '6aa0bfb4223def21034226ce61550ed1efb64da72a2b41a2f7d702a902ece4f3',
      seen: '28e156a91f9436293faab8db478e43ecacb79ba15440887acf0b69119bcfe4d3' },
    { file: 'mateusdigital_el-jamon-volador/files/el-jamon-volador_1.2.1.gb', licence: 'GPL-3.0-only', sha256: 'c2868703b46215ca13fec107a02875dab04e0ee639515fb116a48d07d34e5a15',
      seen: '79d2009e4f42be6809ba96af2fec784508aa98f8b706d50a86aeb0f795fbf0e3' },
    { file: 'maxpirate/maxpirate.gb', licence: 'MIT', sha256: 'ade748a976cc87d382cf538daf441a3545c324c81d5fcda1f89ec0511b227d7a',
      seen: '7288bd4a6ab4d54b06b55156504b59cd279cdb22a20ff1acdbd874cff44b4d4b' },
    { file: 'maxpirateeb/maxpirateeb.gb', licence: 'MIT', sha256: '11320e82aea34d56c3b8b5cabd3c15122ff0bbb281ec397d39b3f80a0bda688c',
      seen: '82d69d8db4f9d8fd8df1cdf1fe9fb41630b03f2b2a431c8472a6c2380f9a129b' },
    { file: 'plantboy/PlantBoy.gb', licence: 'MIT', sha256: '4b62569dfa8eda20912166b66306ff71885282916e78d760e2a7e3ec4ab3aa01',
      seen: '6624748c850f7cec97317a0a8dc6edbfc214c85b08cf55a75a95668fcb49521d' },
    { file: 'pocket-dragster/PocketDragster.gb', licence: 'GPL-3.0-only', sha256: '94d39dfb37aa46c4d7d2523d0d518b0a9d2acbc1bc2d7c5fe73f990566896ff4',
      seen: '2d28f53f72268f0dbc9dd032c1d3c24c8339bb6c6356cb7cb7aebef6a54b9750' },
    { file: 'porklike-gb/porklike.gb', licence: 'MIT', sha256: 'd4ee86833a580c92aa789aef03407b90a6cc6eb27e70d3477c41c970d0cf3f11',
      seen: '9e66a26dc9674b3ea98950ee4d3e64e86576d7f8d972f2ecbaa55fcd889a456b' },
    { file: 'postbot/PostBot.gb', licence: 'MIT', sha256: '65824d3d7df8003f19923b38055a0660c20542cc363894091da661d9d49d13ad',
      seen: 'a670805a0f1302fbcfedb28f35d369e3f2d9222d68835acbcd552467648de838' },
    { file: 'renegade-rush/RenegadeRush.gb', licence: 'MIT', sha256: '0511a3de1bb59a5bd8bcf4e1463df7ea03a2aae66f30542b85ee51aa25f527a6',
      seen: '2be8b1020f16e1957bdf55a2bccf828bfa16f8a5e931fc8a205d1064717c7a7b' },
    { file: 'rex-run-v1-0/rex-run-v1.0.gb', licence: 'GPL-3.0', sha256: '9e074f66648f709528e4fc908dd979d098d74ab54cb24d09a75fa69d674eccaf',
      seen: 'df57bd38af50dcf9b112ca109711f8642b1883dec16c2aa5bdca3c9c4ce97371' },
    { file: 'shock-lobster/shocklobster.gb', licence: 'Zlib', sha256: 'f14efd0340903b1b00d7e8b4b39687d4bc33355ac7742267ccfddfe92f54a611',
      seen: '4efef672c6b962b092b923ea8fb76e2de957b3b74c3af5f5f2dc81e257d2c28a' },
    { file: 'squishy-the-turtle/squishy-magfest.gb', licence: 'MIT', sha256: 'ac1e2eff95cdcf71ed931bd16c88f080038977b8b9dcde433bc023ee6b86c021',
      seen: 'e1940fa77b6ca1bbff17744b549a4cd52e6e56ea8ab6bc50a9ccad6fba1c6165' },
    { file: 'sushi-nights/SushiNights.gb', licence: 'MIT', sha256: '5b3203e60e8815acf75e25c5ae369815da047c0f46b81ad3bcc8513ce7167e25',
      seen: '84fbefe9dada49be75ef603769fa3a0b500861d4f03d6ff6118b4ac97f01e9fc' },
    { file: 'tobutobugirl/tobu.gb', licence: 'MIT', sha256: '5d3871cae77db2287807e8914fd21f76203e73aa3fec20955489d45cb4571d8f',
      seen: '276187832d74ded36fbf1c787011dd6d8d16645b6a9cf99ffbf498dd9f072a04' },
    { file: 'wyrmhole/Wyrmhole.gb', licence: 'MIT', sha256: 'a5e07f89119ee9c93aa50ec1ff828b2441781fa9b1a137f03af7b6c53ce03252',
      seen: 'bfe0683484eca0d14fc8c3346d275435e9b425449eafc58e8bd93f2ad043dc85' },
  ],
  cgb: [
    { file: 'a-slime-travel/aslimetravel.gbc', licence: 'Zlib', sha256: 'a92919a1e0d78683f0a245de55d3fc1a0fc07df74a758084ab2e552cb3bc115c',
      seen: '01c5d6ed57317f6731a1eb1ea1335ef0b8c10e69b9320b4087528b4cffa954f4' },
    { file: 'aevilia/aevilia.gbc', licence: 'Apache-2.0', sha256: '67e784ed61846bc84bfe9f45b9da343371eec6b896ed1b945b64c0aec7aa735b',
      seen: 'a11e1638b46dd8309b35993c02aedbb615cd0675686c0d9a7d3afb946fb891c9' },
    { file: 'airaki/airaki.gb', licence: 'GPL-3.0-or-later', sha256: 'fd8fe6e023d9969935e05e7469c0f687f34a430d1a71fdeb5bb30183ce1ea2dd',
      seen: '41a512d2d174f844834c70ad8527084d7e676f0499c449868042972f61e3e9bd' },
    { file: 'big2small/big2small.gb', licence: 'GPL-3.0-or-later', sha256: '59c096333f93c12c8eb25a5fcffa2be15001abcd5d20b9a82c2bc2dae7e625b2',
      seen: '232deff88e5fefe166dbeb89fba56779ab5c83ab401ec2b2d20ee94019a238b2' },
    { file: 'corrib75/corrib75.gb', licence: 'GPL-3.0', sha256: '9ef17859e70db0adb10f4e7b843f4228a4369acc51ec4b8142515937d7a58ff8',
      seen: '93207696f42f591fdf605e77c7801ed99c5a65509042e790d9e233944035fbfa' },
    { file: 'crossconnect/CrossConnect.gbc', licence: 'MIT', sha256: '5465e7b4aa37ee0d630d2e63a026f282e8d17c213a2bd9f087417e68061e8b95',
      seen: '7e40b8309189f64d28368183e7e948b4b91a2f8b95887583bb4e7f8be07b97ec' },
    { file: 'deved_potion-panic/files/potionpanic_jam.gbc', licence: 'MIT', sha256: '86922a48308031d5ca7e79cecbfbe3b4d41c8f094e0c2a5f90b6ced362d708f8',
      seen: 'd6fa99784505d4a76d503a02dbae693e92e201df827376cfacd336ea1c8a78f5' },
    { file: 'flooder/flooder.gb', licence: 'MIT', sha256: 'fc5b3c68dc9a8685eabe3dc69f937a0e703a236821b3d710bc60c797a85957e4',
      seen: '398129cf3951a76b081fef33911d3e12200b72a269553a6dacff8ea02ed06c3c' },
    { file: 'gb-corp/gbcorp.gb', licence: 'MIT', sha256: '5a39926a23ff50448859b2d924d8bba5a8c68db91563783f0c593a3aa8e7bad3',
      seen: '1bee537e57533e5c89533a1042844ae85f9fb0b1aeea255bf3af5ddd40b151c2' },
    { file: 'gb-wordyl/GBWORDYL_0.85_en.gb', licence: 'GPL-3.0', sha256: 'acc12e3e920e0c432606846da60a5ca9bba21f8012304e8de4a26f88273d14de',
      seen: '10144fbbcbd66cfe8848dbe5fec1520ba1fc9d5ebc57f698c7ef9aa15ab351b1' },
    { file: 'gbhack/gbhack.gbc', licence: 'MIT', sha256: 'f93a27e8b6272771bbba96105a2754f27ffc3f8317d71c063bdbd60dd0d74527',
      seen: 'b3ab38c3ed88efaeb9573a77dcf6bbddfbc94618cf8882645fa06a52bdd6a69e' },
    { file: 'geometrix/geometrix.gbc', licence: 'GPL-3.0-or-later', sha256: 'f13575af6bf87003c3eef8c2cab67a49ca6b02aa23ff6a31a38beb96d6eb1795',
      seen: 'bc1ddc54c4b4ef471c1b01f2fcfb0f8d38d0a70acf47dd5906529790e8c60612' },
    { file: 'gunpey/namihey.gb', licence: 'MIT', sha256: 'd63f596767594c20bd276d5422b80f95304d35ede11271e0d54d8d968d6fbcfc',
      seen: 'a0da03bf2c2812c3aec5bb112fce106790ff67c7b6f3f5f449271eae85cd6986' },
    { file: 'libbet/libbet.gb', licence: 'Zlib', sha256: '079d161bf2bff4f3baec01339b4f6f02ff6f966c69456885a165b97aac11fa12',
      seen: '9e723365d1f58b92246ae599b14e3f90899592af1a81f27f890fd4261d06d8f1' },
    { file: 'plyr0_qulqy/files/qulqy_jam.gbc', licence: 'BSD-3-Clause', sha256: 'bd133d953b54a86b75464e766ba767182758b1eb14399b8b0aac22ff16d3ee5a',
      seen: '33af2937c3a741639070cc5e808d803b1177e97e4734666d92109bd6d1ebabfb' },
    { file: 'postie/Postie-1.1.gbc', licence: 'MIT', sha256: 'a2dfc32e5468fa0a8d2529bfc344528517b7615ad104f264e400c67c5b314a98',
      seen: 'c29a0ed297dda319ba97cfeb9ac2cf2b328bde68ec84ebac40c1c39f44eeb88b' },
    { file: 'rebound/Rebound.gbc', licence: 'MIT', sha256: '195765b8ca3b0fb7d37b7b92d0242d6c7e01ec71f27f93e565fa081e449cbb92',
      seen: 'b414f83d544265131f8b305a4190d44d972698de8bfe35680efe8d6f0dc3789e' },
    { file: 'rex-runner-gb/rex-runner.gb', licence: 'MIT', sha256: '91bd12159d30e86cf4eb0312f28ff1c394e701085d6a8ca641ed92b2bcc8429c',
      seen: '92b54875bef8d17c50e0f3c24b836bd994b57867225f2550d22b50bbf48f9efa' },
    { file: 'tobutobugirldeluxe/tobudx.gb', licence: 'MIT', sha256: '0a0e8018dbbc8d7f8cd99f05e7cdc7b4cc9e358ecfe9377ebfb2291a84c6e310',
      seen: 'd4947a24c784dcc2828249ff5d49a1754cca701e3107fd91ce9d34ea6312a284' },
    { file: 'trabant/Trabant_1_3.gbc', licence: 'GPL-3.0-only', sha256: 'd8d89d8972b1282ca30d3d3603bed462ba2bd704d9e767769c373f713d858127',
      seen: '8bc14d35f9b3f75aa81e3f50408a487a582597477d8eb4ca69d07a994e3a0ce5' },
    { file: 'tuff/game.gb', licence: 'MIT', sha256: 'ca28220f7f04460cef5d652a6298989ff00efe92e2a08a67f874bc865d98f7a6',
      seen: 'e3ee28a29422ae213bdcc8776c37c9c8ac63dfca3fb2c3c7dbc69844d37a95a5' },
    { file: 'ucity/ucity.gbc', licence: 'GPL-3.0-or-later', sha256: '0d608db175dd8ba22780be5df5fc17bf135876f6964f58ee141e4f8d81c62947',
      seen: '42e29f68e5b54bf898e2a9c89c1effc59f94799a6c9cb0aa7650e6e69cf522f6' },
    { file: 'unstoppable-knight/knight2.gb', licence: 'MIT', sha256: '42637b68a3d2806062ba410eb848e7ff2c021829a0fb616d15e3b56643f241fc',
      seen: 'e0531feff88485d76099b22a4b934b2d72c27928bab1f8b7b287649593cb3bac' },
    { file: 'waternet/waternet.gbc', licence: 'MIT', sha256: '76bfa37e0db237d5d50a3084fca9a876592aaabfd6a9533adadd2d356998423d',
      seen: '5dbc783031d30a330ac42e622a7d09001dedaeae5d988ad299ab1feef77fdc9a' },
    { file: 'zone-booth_pizza-palace/files/pizza_palace.gb', licence: 'GPL-3.0-only', sha256: '40ae5e447079216af2a95ff446039aa3b65d42edaffee9e113305d1a4bf5ed33',
      seen: 'c95f4e4c4cb8aac18acac23a46accc4a9cd32645e6469f2a2af95decaf9fe2a8' },
  ],
  gba: [
    { file: 'apotris/Apotris.gba', licence: 'GPL-3.0', sha256: 'e5e7b124407d97cb1268b3bde4239bd2f018e133b1cb7990a635fc01937e78f6',
      seen: 'f8c9be2f5ff689c583c6fd6a3730b1cea5c87bfb7811a371b2ac32a31f86e2d2' },
    { file: 'attack-on-voxelburg/voxelburg_jam.gba', licence: 'GPL-3.0-or-later', sha256: '9522f3e7a89640616c5397cf259785a85839692df9099a6caf73cc8a422a80ec',
      seen: 'f01aac29a022bd6977944b977d4feb372b1524f84557a703fdfcf03e05e815fb' },
    { file: 'breadmakesyoufull_gbadev-containers/files/gbadev-containers_jam.gba', licence: 'Zlib', sha256: 'd33fcfe3cdf70316550e7b29a4caa16c2104c6fd8fa6ecc31752a702210b7438',
      seen: '116cdeef37e9ae72f83023e0ba14360049f91471b308254e95867c1bc8ab6cf8' },
    { file: 'gbatris/gbatris.gba', licence: 'GPL-3.0-or-later', sha256: '607ba9f6ad2a3b7af9863bc8ee979fe77c77619119c22e8ab04cfa4729255c67',
      seen: '933d62f88577b5eeec5d0350af16231b96a4886bb51f642e2887ce9754ea9b4a' },
    { file: 'grimlight/grimlight-v14.gba', licence: 'MIT', sha256: '440759f57cde56652713421c1d537c9742363981fe5a3190960962a46f6f8132',
      seen: 'a9f0c2bf08b4627a162113296ab8d9b88ff6a86b06ec51c2c726332c3fe8ed62' },
    { file: 'jeremyelkayam_trogba/files/trogba.gba', licence: 'MIT', sha256: '0dffc8fadf30fad67942c35aa5996a2d0aa92da66be585ea52e3b5961770ca36',
      seen: 'fc1a0442dbdf77d9386b1e0f6886411a539687eee460b8f539345b05f4c9e7f9' },
    { file: 'meteorain-gba-jam-2021/MeteoRain.gba', licence: 'MIT', sha256: 'ce45d4624c385bf2aa4545aee8613cfff5f4b1f3879a0c704dfc5e349f64798d',
      seen: '6e636ebf759f408193682a30dbd18d69c943af85965333942140cd4f6d8a39d0' },
    { file: 'minicraft-gba/minicraft.gba', licence: 'GPL-3.0-or-later', sha256: 'd0a62b6457b0d6fab383c417dca7ce9bcb9e239ced4c047e5fcbd1e010844caf',
      seen: 'b2721babd29091b29cf46825d05b257b17528e13e01db29e7e69c58ac61de241' },
    { file: 'origamiscienceguy_galactic-quest/files/Galactic_Quest_jam.gba', licence: 'GPL-3.0-only', sha256: 'fc998703b8abd960e718c76facab75ed89fa4e7eb3ff8fad6ebf9ea23475770a',
      seen: '8db6d62411a640da4b9ac5056391c26e30b0ddf0d98e63820a6674787ec75c4b' },
    { file: 'piugba/piuGBA_v1.10.0_demo.gba', licence: 'MIT', sha256: '9ddd3877b59f9dbeb745ebb6f69c6760ea1f129cdc93aee95eab09c329ee60c4',
      seen: '52804c125bc250f387459c285668032bc33d040aded49f50c44c954008e9fd09' },
    { file: 'solar-guard/Solar_Guard_GBA_JAM_2021.gba', licence: 'GPL-3.0-only', sha256: 'cfd07990e0fa05611fb36b3230d68cea4b65ae11482e822b5b6f97a32a8b88b0',
      seen: '29e308a071cbd83d2689f31174682de80add1575c3686271d6878fc77823d292' },
    { file: 'the-hat-chooses-the-wizard/the-hat-chooses-the-wizard.gba', licence: 'MPL-2.0', sha256: '77d180e4d4668256e7af39403d107ff522bdaa0ede27a206772ac05d5b36a066',
      seen: '64f6f2d86c06b86cd0cfdda1cc367dc932b71875b9563eb7e3f81203670efde7' },
    { file: 'the-purple-night/the-purple-night.gba', licence: 'MPL-2.0', sha256: '646c2a5d3405c82c7f165bfdff99e3ffd372b02f861017da9ec1f623cdfb3edc',
      seen: 'bffdd68eaf911e117302eb20986bf0318462bde9ea780d3ca401b6160f176821' },
    { file: 'ucity-advance/ucity-advance-v1.0.1.gba', licence: 'GPL-3.0-or-later', sha256: 'c94413b46c45af5d4ba050f69a53db0df7a4bd5f58b13e347f64f8eed03cff7a',
      seen: '20fd5501eeacfa74221fb08409e8577edf1ce74ed42f316483aa99024ae4aeb2' },
    { file: 'xniq/xniq-alpha.gba', licence: 'MIT', sha256: '49da35070ebfc3760a07354a0f90a68c16bd0590046cc99d8a7dfcd947563cc1',
      seen: 'e2ab01691e529319789782b9867b1387cae9472fc67c08f3ec347876fefbc81b' },
  ],
  nes: [
    { file: 'annalog/annalog.nes', licence: 'GPL-3.0-or-later', sha256: '4f485e6583b3543ec6976c618c0bcfccd2a164ed7018cf92ff8c0f27b507061d',
      seen: '987b71acc405a6cc48466f12341d9af4b4ea73d501c1444e8107cc84a1f42d17' },
    { file: 'croom/croom.nes', licence: 'GPL-3.0-or-later', sha256: '9b0b1e9b14b07a2e69db287e04f711e16af42b6cc85523b66bdfa640df80507a',
      seen: 'f2cae05f95fe7ffdd8456e374dc64a29ebb925f08c66b4f51448b29305e2689c' },
    { file: 'cybercoaster/cybercoaster.nes', licence: 'CC-BY-4.0', sha256: '40a7631e1ae15b2120437f080b623ea23c11d475429d568f11d33b0f80e234b1',
      seen: 'a6e03c53e8876f9eba83f40f4df3e75ff3546e258b62f1b2d4d53c50517d4266' },
    { file: 'novathesquirrel/nova.nes', licence: 'GPL-3.0-or-later; its pictures and sounds CC-BY-NC-SA-4.0', sha256: 'e4780e90b9d1587489bfb797d2ca395be21371ea9262fa9f87f99324ec6960ab',
      seen: '7a4bc40a20e50e36367c7db1b2e3abfaed90ecbf7c2bb51b9e2a2eb5f04fb192' },
    { file: 'rhde/rhde.nes', licence: 'FSFAP', sha256: 'b2c4748a5b3651e393572046daf126213653b58b55472cdfdf4b863834dd0241',
      seen: 'cba750948e3809d465c10732206209390f27762ae226088bfca94ffb7219ac36' },
    { file: 'thwaite/thwaite128.nes', licence: 'GPL-3.0-or-later', sha256: '80e0918ea17577477c2f1b16beefadf457f207931ffbeae7612d8d230f999843',
      seen: '2fd04860cab94830ac8fd52d69a038f246bf8d868cd965bb2d2e39f01e719232' },
    { file: 'zap-ruder/ruder.nes', licence: 'Zlib', sha256: 'dc007ccbeeb8aebe19e8ec08091c0a1140a22254804d7443dc82f3b955934d8b',
      seen: '87d791f51802a24fbd3b8d9549ccf4a615ed39b9c3673cb1bc75b00c36462ee4' },
  ],
};

async function pinned(env: CheckEnv, url: string, hash: string): Promise<Uint8Array> {
  const bytes = await env.fetch(url);
  if (sha256(bytes) !== hash) throw new Error(`${url} is not the file this check was written for`);
  return bytes;
}
export const cartridge = (env: CheckEnv, on: Console, game: Game): Promise<Uint8Array> =>
  pinned(env, DATABASE[on] + game.file.split('/').map(encodeURIComponent).join('/'), game.sha256);
export const bios = (env: CheckEnv): Promise<Uint8Array> => pinned(env, BIOS, BIOS_SHA256);

// The buttons held in each frame, by their numbers in NAMES' order as bits: none for 2 seconds; then Start and A in turn,
// for 8 seconds; then any button, by a fixed pseudo-random sequence (a 32-bit xorshift). Each is held for 8 frames of
// 24, a direction for 20.
const NAMES = ['A', 'B', 'Select', 'Start', 'Right', 'Left', 'Up', 'Down'];
const ANY = ['Start', 'A', 'A', 'Start', 'A', 'Down', 'A', 'Right', 'B', 'A', 'Up', 'Left', 'Right', 'Right', 'Down', 'A'];
export const BUTTONS: number[] = [];
for (let frame = 0, state = 12345, held = 0; frame < FRAMES; frame++) {
  const part = frame % 24;
  if (part === 0) {
    const press = Math.floor(frame / 24);
    let name = press % 2 === 0 ? 'A' : 'Start';
    if (frame >= 300) {
      state ^= state << 13; state >>>= 0;
      state ^= state >>> 17;
      state ^= state << 5; state >>>= 0;
      name = ANY[state % ANY.length];
    }
    held = frame < 120 ? 0 : 1 << NAMES.indexOf(name);
  }
  BUTTONS.push(part < (held >= 1 << NAMES.indexOf('Right') ? 20 : 8) ? held : 0);
}
// The same as the bits of the Game Boys' `buttons` (right, left, up, down, A, B, Select, Start); the Game Boy Advance's
// `keys` have NAMES' order; the NES's `pad1` has A, B, Select, Start, up, down, left, right.
export const GAME_BOY_BUTTONS = BUTTONS.map((held) => ((held >> 4) | (held << 4)) & 0xff);
export const NES_BUTTONS = BUTTONS.map((held) => (held & 0x0f) | ((held >> 2) & 0x30) | ((held << 1) & 0x40) | ((held << 3) & 0x80));

// The backup memory of a Game Boy Advance game: its program holds the name of the library that uses it.
export function backupOf(rom: Uint8Array): Backup {
  const text = new TextDecoder('latin1').decode(rom);
  for (const [name, backup] of [['FLASH1M_V', 'flash128'], ['FLASH512_V', 'flash64'], ['FLASH_V', 'flash64'], ['EEPROM_V', 'eeprom8k']] as const) {
    if (text.includes(name)) return backup;
  }
  return 'ram';
}

// The bytes of a picture: a Game Boy's red, green and blue; the Game Boy Advance's 15 bits a pixel, low byte first; the
// NES's red, green and blue.
export const PICTURE: Record<Console, number> = { dmg: 160 * 144 * 3, cgb: 160 * 144 * 3, gba: 240 * 160 * 2, nes: 256 * 240 * 3 };

// The result of a run that shows these pictures, one after another. The first of the Game Boy Advance is left out: the
// console starts in forced blank (GBATEK, "LCD I/O Display Control"), which is white, and ares starts its picture black.
export function resultOf(on: Console, pictures: Uint8Array): string {
  let all = '';
  for (let at = on === 'gba' ? PICTURE[on] : 0; at < pictures.length; at += PICTURE[on]) all += sha256(pictures.subarray(at, at + PICTURE[on]));
  return sha256(new TextEncoder().encode(all));
}

const DOTS = 70224; // in a frame of the Game Boys
const INPUT_LATER = 30000; // dots from the start of line 0 to the place in the frame where the Game Boys' buttons change

// A cartridge's pictures on UGM. A Game Boy shows none while its LCD is off.
export function pictures(on: Console, session: Session, rom: Uint8Array, gbaBios?: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = [];
  if (on === 'gba') {
    session.load('bios', gbaBios!);
    session.load('cartridge', rom);
    // The picture ends at the start of line 160, and the buttons change at the start of line 80.
    const LINE = 1232;
    for (let frame = 0; frame < FRAMES; frame++) {
      session.run((frame ? 228 - 80 : 80) * LINE);
      session.setInput('keys', BigInt(BUTTONS[frame]));
      const { rgba } = session.run(228 * LINE, { untilFrame: true }).frames[0];
      const picture = new Uint8Array(PICTURE[on]);
      for (let p = 0; p < 240 * 160; p++) {
        const v = (rgba[4 * p] >> 3) | ((rgba[4 * p + 1] >> 3) << 5) | ((rgba[4 * p + 2] >> 3) << 10);
        picture[2 * p] = v;
        picture[2 * p + 1] = v >> 8;
      }
      kept.push(picture);
    }
  } else if (on === 'nes') {
    session.load('cartridge', rom);
    // The picture ends with line 239, and the buttons change at the start of line 0.
    for (let frame = 0; frame < FRAMES; frame++) {
      if (frame) session.run((262 - 240) * 341);
      session.setInput('pad1', BigInt(NES_BUTTONS[frame]));
      const { rgba } = session.run(2 * 341 * 262, { untilFrame: true }).frames[0];
      kept.push(rgba.filter((_, k) => k % 4 !== 3));
    }
  } else {
    session.load('cartridge', rom);
    const lcdc = session.machine.regSlot('board.ppu.lcdc');
    for (let frame = 0; frame < FRAMES; frame++) {
      session.setInput('buttons', BigInt(GAME_BOY_BUTTONS[frame]));
      for (const end = DOTS * (frame + 1) + INPUT_LATER; session.tick < end;) {
        const [shown] = session.run(end - session.tick, { untilFrame: true }).frames;
        if (!shown || session.machine.regValue(lcdc) < 0x80n) continue;
        const picture = new Uint8Array(PICTURE[on]);
        for (let p = 0; p < 160 * 144; p++) for (let c = 0; c < 3; c++) picture[3 * p + c] = shown.rgba[4 * p + c];
        kept.push(picture);
      }
    }
  }
  const all = new Uint8Array(kept.reduce((n, p) => n + p.length, 0));
  kept.reduce((at, p) => (all.set(p, at), at + p.length), 0);
  return all;
}

const SOURCES: Record<Console, readonly string[]> = { dmg: GAME_BOY_FILES, cgb: GAME_BOY_FILES, gba: GBA_FILES, nes: NES_FILES };

const homebrew = (on: Console): Check => ({
  id: `${on}-homebrew`,
  machine: on,
  async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
    const sources = await Promise.all(SOURCES[on].map(async (file) => ({ file, text: await env.text(file) })));
    const gbaBios = on === 'gba' ? await bios(env) : undefined;
    const designs = new Map<string, ReturnType<typeof elaborate>>();
    const items: ItemResult[] = [];
    for (const game of GAMES[on]) {
      if (units && !units.includes(game.file)) continue;
      const rom = await cartridge(env, on, game);
      const root = on === 'gba' ? gbaRoot(backupOf(rom)) : on;
      const design = designs.get(root) ?? elaborate(sources, root);
      designs.set(root, design);
      const got = resultOf(on, pictures(on, new Session(design, wasm), rom, gbaBios));
      items.push({ id: game.file, passed: got === game.seen ? 1 : 0, total: 1, failures: got === game.seen ? [] : [`SHA-256 ${got}; the other emulator's ${game.seen}`] });
    }
    return { check: `${on}-homebrew`, unit: 'game', items };
  },
});

export const dmgHomebrew = homebrew('dmg');
export const cgbHomebrew = homebrew('cgb');
export const gbaHomebrew = homebrew('gba');
export const nesHomebrew = homebrew('nes');
