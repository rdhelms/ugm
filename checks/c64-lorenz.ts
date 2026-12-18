// Wolfgang Lorenz's C64 Emulator Test Suite, version 2.15, as VICE keeps it (testprogs/general/Lorenz-2.15 of VICE's
// test programs, https://sourceforge.net/p/vice-emu/code/HEAD/tree/testprogs/, at revision REVISION), fetched at test
// time: the suite's readme states that it is public domain, and that "the suite doesn't stop on my C64-I/PAL". VICE's
// copy converts the source to 64tass and ends each program by writing its result to $D7FF ($00 when it passed, $FF
// when it found an error), with the border light green or light red, for VICE's testbench (testbench/c64-testlist.in),
// which runs each program alone for a number of cycles that it gives. The tests here are those of the test list for the
// C64 with the old CIAs (the 6526s that machines/mos6526 describes): its entries for the suite but those marked
// cia-new, with the cycles it gives each.
//
// Each test runs on the Commodore 64 (machines/c64, root c64 with CART = 4) on the WebAssembly tier (src/wasm.ts), as
// the setup "A program" runs it: Open ROMs' KERNAL, BASIC and character set (fetched at test time from their publisher
// at commit OPEN_ROMS, under the GNU Lesser General Public License, version 3 or any later version), and UGM's loader
// cartridge (c64-prg-loader.ts) with the test's program file, which types RUN. A test passes when the processor writes
// $00 to $D7FF within the cycles that the test list gives it, counted from power-on; it fails when it writes another
// byte there first, or when the cycles run out.
//
// Three checks run three shares of the tests: the 6510's (machines/mos6510): the tests of the suite's disks 1 and 2 but
// MMU, MMUFETCH and CPUPORT, which test the processor's instructions, their timing, page boundaries and wrap arounds;
// the board's (machines/c64): MMU, MMUFETCH and CPUPORT, which test the processor's port with the memory map that it
// chooses; the 6526's (machines/mos6526): the tests of disk 3, for the old CIAs.

import { elaborate } from '../src/elaborate.ts';
import type { Check, CheckEnv, CheckResult, ItemResult } from '../src/evidence.ts';
import { Session } from '../src/host.ts';
import { sha256 } from '../src/sha256.ts';
import { wasm } from '../src/wasm.ts';
import { C64_FILES } from './c64-test-card.ts';
import { LENGTH_AT, PROGRAM_AT, prgLoader } from './c64-prg-loader.ts';
import { unitsOfRun } from './singlestep.ts';

const REVISION = 46550;
const OPEN_ROMS = 'ad178dbe4d48cd6a317737a8e0e7e662f7e33d32';
const STEP = 1000000;

// The Open ROMs files, as machines/c64/setups.json pins them.
const ROMS: [string, string, string][] = [
  ['kernal', 'kernal_generic.rom', '88e86ed3d0c710edab8f90ad146faa8de1ead11f43494b176c7b54724ca721c6'],
  ['basic', 'basic_generic.rom', '54a1464b4b27c9dc61bbd62a818fdd12ec99af9089111005a5add0ad0e6bd5ec'],
  ['chargen', 'chargen_openroms.rom', '5e3451466841b93df7e01e4b635b07b8d8633351bae483b1961d96b3131186e7'],
];

// Each test of the list: its program's name, the cycles the list gives it, and its program file's SHA-256.
const TESTS: [string, number, string][] = [
  ['start', 30000000, 'f2f37fa5f653e31161aba0435f1a2fac45afbca76292a7787d212977ac09cb3e'],
  ['ldab', 30000000, 'fa3169f785ff713973c149dcef1b95961141e3a5da1616f78925eeed510af7b2'],
  ['ldaz', 30000000, 'a303380aff93bf72e2fa72ace2c394a39ea6ade14554cc9971f0f75f66f5f5f2'],
  ['ldazx', 30000000, '1c57ad160ae0fc609584d89c27222cd7a26b747bf2a40f728fc81857f0b517e3'],
  ['ldaa', 30000000, '1b8ae59840d47d40394cbfeae5c0bcecaea6bdfabad819846d09f6098bf88035'],
  ['ldaax', 30000000, 'e8822469de1f66991077564402c07ab5106e6f93fe5d34959c2f6e428cc6c0ce'],
  ['ldaay', 30000000, '94ea5645579ee3a32e630c509cdee3b99098f2abec79dd0d69509385aa5ac01b'],
  ['ldaix', 30000000, '4b25081e21e90873d3d2de10f3a280fa15be54b6890122c21873f1514a72cb9c'],
  ['ldaiy', 30000000, '3036d401550b346c9a6f8a6ee568a599bd19de35d69ff253b4343f2dba79eed8'],
  ['staz', 30000000, '2ed0e068d4b2369c3aa51c3846ee67731a32a2692f9f321b7099a737b7d400ae'],
  ['stazx', 30000000, 'c723d42869f5893f549683fb6223985968e0a2b6ef1a999c6838936a1e10493c'],
  ['staa', 30000000, '3b543fedc0fe92d51f6da2e0534bdea5e6407c626e7b3ae44c8ab041536595d4'],
  ['staax', 30000000, 'dab8b1d0da6e6eefee65dd248cf2cefe4f95f491535c70e26e8fdfdb609c5282'],
  ['staay', 30000000, '77cdd0f5655837c0fb8c660465e7505d6fb81e69d4ffaf799628792c0edb95db'],
  ['staix', 30000000, 'b87682b0fc2598625aa7fdf26f9e46be8bbaa75c16dc9a8e41773ed812de25e5'],
  ['staiy', 30000000, 'e95c0fe94c52145297d46a77661b8ebc20d42fd871a8aed41c6d1e976a79103d'],
  ['ldxb', 30000000, 'fe2175cd14f1647dc0575ce506b239294e42b0f5ea75b0ef9ca98bcfff575c32'],
  ['ldxz', 30000000, 'dc4688793c8aba1c4524a571e1fb23b70e2d0aa2d44dd92c8c63d53b1b8b9552'],
  ['ldxzy', 30000000, '62e7904bb9b3e122ec40d8ab71ae4a580abe62c5c714424b7202f2a584134a9b'],
  ['ldxa', 30000000, '968b38e998fbe0bd6959f3d54d6179f590fdd5202f61ef2f4ee3180b58b23998'],
  ['ldxay', 30000000, '73c14a9d23589f96bbab790ee7269bc1ed3f5afdc62df653cc1f8ddafde18e0a'],
  ['stxz', 30000000, '1460f99194a14da4604f2bdbd9d60695a366cc787f9d49561673a4f74bbe9286'],
  ['stxzy', 30000000, 'd19c8550edcc9d275e0a9c27da68da3d24c0dda75db78900c034632a03a1ed50'],
  ['stxa', 30000000, '9f7d86030e9ef4e278b021461b344a21e984bf8a5b7d11a1addf76330a7fdd88'],
  ['ldyb', 30000000, '7b51129999e1f97c62a3daa7aebbe77555ac5cdb2de5950db6c563f7b676d9ba'],
  ['ldyz', 30000000, 'c683476fe13018f1248edaeeb956d3eb797cb4d9cfba79cda2e413fe57fb1821'],
  ['ldyzx', 30000000, '1baab3fa6c2a588af5729531dec3c69299a212beb5ffdb79a60e975c4f11365c'],
  ['ldya', 30000000, '7ee755d89eff8e9fdc4b342462386a3dc9f4360aa8b047954b347dca310dc58d'],
  ['ldyax', 30000000, 'df688a5dad0f07657a083e28185ca17b2f43f06bc09cff8ac2c86ba915106e4c'],
  ['styz', 30000000, 'a32a17055deab58f1f62017fcff95118fea1e2aba8e8597450df78a4a9085b1d'],
  ['styzx', 30000000, '91280fc05b3e3e39b2f5ded957bd71558e93815af1b06638ccd4e46f6e4d854d'],
  ['stya', 30000000, '196ec7c2734f13e46cedfb43a78a335c11010c71ad2cd8860bc95d5ccdd15e1d'],
  ['taxn', 30000000, '927cdb2197ef23d789ee5779f60f06b1955f8a6e9266e8dc45ed3ae0f89c5714'],
  ['tayn', 30000000, 'c4429859767f4b7c17a72fc1091604f6c52e847403685bdb7831afddba5c0652'],
  ['txan', 30000000, '0696cf7bfa7b4ea1faa61c1000e9a88e37c26683d6f02d19e7dcfd3a5ab27fd1'],
  ['tyan', 30000000, 'bead0c9fb65143bc117f3f473885f0fe04b2cc4f52350136f644c7fa49b32b54'],
  ['tsxn', 30000000, 'cfaeace9b6780a58dc33709bc882eded2b19c8cf476fa98edbcf069c32e8016e'],
  ['txsn', 30000000, '2182ce79ad8e4c701a9c465fe56e274c3941af13a0fbf1f6315849cc3a926215'],
  ['phan', 30000000, '3bd9830928a720ff10e7f1d5a385b263ac667c42402634492466fa86c4b2bc75'],
  ['plan', 30000000, 'ba6f43b75b24c6dd145f9c5422f69908c7bdc4a2c29a139232d045d44b1c759e'],
  ['phpn', 30000000, 'f2f5d3b840a2e98667ee2115474efbe22a8dd1f7c2bef7943be82ba172f151c9'],
  ['plpn', 30000000, 'd6bd02fdd17c18041bc5c0b979fcecdb0c5b00098943e18012a98c55259ea7e4'],
  ['inxn', 30000000, 'da7bb66b9cba043b2f81002f1ab67da60041bd2dae4ef68fef42f581b24245ae'],
  ['inyn', 30000000, 'f886dcc6f334192fcceef7baeeb6eb1da628214b0fbe8a6a4e17da155b056f5d'],
  ['dexn', 30000000, 'f702d2586f8ce8f4789e5dece7881a8deecbfc642296e00a859219d1c861ad3f'],
  ['deyn', 30000000, 'f22f0906499092d6b2b818d80d76dbc90bd22a9789c238ec96f120dbdbbb31a3'],
  ['incz', 30000000, '86b87f483e007c4c32f2be825fe3c8f78fdadacca671d96a1c1f7a47c523b3a0'],
  ['inczx', 30000000, 'e3d8ee878b2158fd9f337cc97fb1b417a05eeb299598221e18630b07ff020169'],
  ['inca', 30000000, 'a81a72ce3e7a94b1e88f3024104d3d70ed8757905c47f119f048ac0090c815c8'],
  ['incax', 30000000, '87fdba31388c701530bd264492e668718bb8da5042c66ec3d6dd0093d7abe477'],
  ['decz', 30000000, '3b2bc98c0d19f5be26d2f35febda8bb83b3aeb2a8d3d240b106dde28ae433c5e'],
  ['deczx', 30000000, 'ec8b69882e471aa62d3578a9a9bfedeaf23c5e5c6e0634dc68c068d10946898f'],
  ['deca', 30000000, '563ed659659d0048e25b4d77209a2c60d3535054b2345b33a91d4e338573148e'],
  ['decax', 30000000, '181b98a7706d9974d0f1dc73280c9f0f6b95a50e616c073e42229b043282df55'],
  ['asln', 30000000, '38e26ed1d253d45b2cc79e8ca9e750b0fd16479f6831471ddd6a8adcfe9c78f8'],
  ['aslz', 30000000, '80953a3556f841597d25407ebbeb426144d783a2b8a9958db0bae29eb88f49c5'],
  ['aslzx', 30000000, '63a84848896e7f99d3ecbfde51a3fce5066dfd9cde1e990b16b009045b6f5437'],
  ['asla', 30000000, 'ada558ceee5480b08b987a91e64e9d5262f263e22acd69e4eb2f8ad222736edd'],
  ['aslax', 30000000, '2faadd40ee12e10419aabe13149bdef9b1e53ad382ab80a0001c30c08d5a2cd3'],
  ['lsrn', 30000000, '38143418dd5957de7d56d5ba5b539870b7ac8a3645bc278b40fae12676794e15'],
  ['lsrz', 30000000, 'fedddf0df09b0a22ad5119a1f77be6e299a9f9e64c428fda9215e5a75e243f52'],
  ['lsrzx', 30000000, 'cc5036269ff313717fa5a57d419520ced6b3d794e8faff46eb1b2bc866a0bbbd'],
  ['lsra', 30000000, 'ae0aa3406e577fa687c1cbd8bb6b7820cb414d28d1d429d8181b1bf11645ed7d'],
  ['lsrax', 30000000, 'd0bc6c989417d20b65f9eae53209742f6f2d73f82f3e143842be1a204885e9a3'],
  ['roln', 30000000, '669f5de00050a68436ef4db039c1e7daf9c069b376411dbddc1e0f96c84a554a'],
  ['rolz', 30000000, '2569b5d5bd432115b076fdb0d83e9a7141a491f712cebb1fbf7516b93126e801'],
  ['rolzx', 30000000, 'b3923c7a3b6e3bbcc16359e5eb117ef267ae5c990fd0ffc01ff1d9818ff41fcb'],
  ['rola', 30000000, '53538570154b1ed1b93444de3375fbd3fa1267a1903f230172c86b4dfdce322c'],
  ['rolax', 30000000, '923cd0456eadac12159ad1d6c442b3383db9d88c16c082b4e2f72ea2383b8a9a'],
  ['rorn', 30000000, '7e9f446fba202c01ac468d38d97500a3ba268f4fb626549a3bf71ca5d7ec8ae2'],
  ['rorz', 30000000, '37242755a6004dcf2d7e0d649e31296db224b3d27d794016010c7b598d8831c2'],
  ['rorzx', 30000000, '7782f263dcbe55c4fa7ab538173f673256a668deaea2840eed4ac3c2efa07c66'],
  ['rora', 30000000, '0f4af58decd6f791464c736603bf69a0573c64f54d72fbdfb3392c65b64e3d28'],
  ['rorax', 30000000, 'cfa02109b513eedb987fe778ede5a94a844c0aeca6754ca546a2a050cf010cbe'],
  ['andb', 30000000, '2a4b94d194addc81cb2e9c16e14a4296828a72790dd333c445d92b6dabb08ae1'],
  ['andz', 30000000, '2e1e3c5a6349031480276bcb03f892e45ae537df09ce490fd65e21c8b7993de7'],
  ['andzx', 30000000, 'c34dcddf31933a19e28634fde0b9db4afeaa2a0f97a635fcb5503d37541e1ba7'],
  ['anda', 30000000, '328e0d78736fd6af2e5b4fbbf9faa5ad1188c532a715eac67691a8490ea289b0'],
  ['andax', 30000000, '577a052b797dffd0b61911f614e6d54c9d75e4f7f637d2c8aca5c35cee36e898'],
  ['anday', 30000000, '40b878522927fbcc39cd83ffc72f18f731d17acc4f1faa15064cead1fb8f83cf'],
  ['andix', 30000000, '3427c4e37e352acce276a815722160dbd1d1453bc68aa022f5a66cd30943a501'],
  ['andiy', 30000000, '64c0e94cc2ece0b3628c794d0e48104803f4a14352f790998504b637d48f601e'],
  ['orab', 30000000, '8219e810e522a24560678ea170c3e0f47cb36e794e7d81e90e114dafd15f059a'],
  ['oraz', 30000000, '140e0d988e7fb9bb0381441e9154a2342ad79ab1f52fe62e494814e3fb9e4ca0'],
  ['orazx', 30000000, '49c84524c4a6e5d39f9ecad536f2ac3fe2b4c85a85e5510db0757decba5b9b22'],
  ['oraa', 30000000, '634b862112e269f8c5afaf57c398f45888b7d17a8d93d7bfecc3779df1689d84'],
  ['oraax', 30000000, 'd85db6f72e066f106101cc75fca372e805407d3e3dd8cd802d9bb11859b7c2b7'],
  ['oraay', 30000000, '5d1892a538d953264d5ff4552e534a60dc5654d1fb0ca4270ac82fe07ed8eae1'],
  ['oraix', 30000000, '63c329997915baf006b8a8e642909a6466ce2f2445217279ed2de4683be901c6'],
  ['oraiy', 30000000, 'fb1a818fad77e9fb87e06193e85debfcd7dec2e7140e790e5651196cb2d2bf89'],
  ['eorb', 30000000, '849e2c8ffa67d33412876743f70de1998be8c7d4fe8a272e08d032ac8d2ed3f9'],
  ['eorz', 30000000, '6aa8ac93008b4eb985799f858ba0c52463e4f37556f395fd83c9a52fb9a4aeef'],
  ['eorzx', 30000000, 'e14f3d484012a66ed7e639fd1a61c1bb847df8b1600b37f6187cb4b8e09caa95'],
  ['eora', 30000000, 'ce8e49bee8e8e9810297917a12bc2a2d37eab3aeb9ff92b0a1fed35d4789e98f'],
  ['eorax', 30000000, 'd54fa2e318da375a75ff3613ad37299ba2c8606e761a7dc4efa211e8ad78462c'],
  ['eoray', 30000000, 'dcd06d10f69a5ee5a4504687f07aa4c471d9b1bf0baece9e7360f97af04176d1'],
  ['eorix', 30000000, 'ed6855416dfcd8eda9dc64c2e61db1478ce0ae0970fbbf47a5affd4b4b2387ff'],
  ['eoriy', 30000000, '860b5cbcac87abf10847f31b305ab0c83619784704fad4bd929789c47ab8a85e'],
  ['clcn', 30000000, '55e6627c0055a4ad85fcef13bd97451a193b45aa315e227ce6399589924f58ae'],
  ['secn', 30000000, '8ebabfbe809a807094cc8d7a840c735e08904c3f41162366dc8e1350a2688b70'],
  ['cldn', 30000000, 'd205e92651a4c6c271596e40d00960809153c803c6e189afe8108dc49aa35fc8'],
  ['sedn', 30000000, '0e69f3d7d892a85ba6f8aaae1248948fbeb4928ad4037da1ff2f90ffd3ba3f1f'],
  ['clin', 30000000, '9259c18b0411baf8cd3d3721e0c7b5cd36bc1914cebf387f0a5ea3e6d2dfe693'],
  ['sein', 30000000, 'e9cb313f5443f61323cfbf71321c10236e042dc3659250dbb1575fde434cc190'],
  ['clvn', 30000000, 'c51171e52aa2f9bea71be90201b924cdccd38d187723f27cd81e95d0d4b0cb0d'],
  ['adcb', 30000000, '774f7f920130a1f0c5b42527e9dec1439bd729b05e5415dd18c72536f06b8904'],
  ['adcz', 30500000, 'dd5ec2cb0e91a202141ebdfca395dbe920c82c89eb98401989ca4d222982f055'],
  ['adczx', 40000000, '2fa0b3956b94a5380733e28b57553cae7239780c51464bad4ca830b67770b75c'],
  ['adca', 40000000, 'cf648cc0da02abdfa4dbe110b1736eac4709b20e3eda802a4d72126f6192731d'],
  ['adcax', 40000000, '41d979dffbbed5af28ea0c76c4d7922f493a61a7cc9da618c185a9dda58d7e5f'],
  ['adcay', 40000000, '77bd4109e1980e44f67f31076456bf680984ae5e6e60466acfde640c64e7334c'],
  ['adcix', 40000000, '97aae21757be0db098c1c8c7b996d15553972d9a59af8a3d4a91a1ab41dff27e'],
  ['adciy', 40000000, '3c954f71f901e33aed49528f6fc388b12c35713c40a5dbd8858deda57af7bc2b'],
  ['sbcb', 30000000, 'd73aa8151511e503a53d2718b12bd248150c2aaafd073e08efdb2f5e688bab47'],
  ['sbcz', 31000000, 'a7d7f981aca8383478e02869ed029a62dc5e6aef5e8ffd66831155674ace06f1'],
  ['sbczx', 31000000, 'a4729ef04251bc29b01949999afa9ee5373ba039afda6cc61bac44576ad28103'],
  ['sbca', 30000000, '085cfa6289cef53d2fb86021b845cbb3254cb87e1810603c308403bb733c6f11'],
  ['sbcax', 40000000, 'be812130876ccb72cf11f8a72800c5d51a0e080c5075b5f7766cc96cf7e4c5c5'],
  ['sbcay', 40000000, 'da432cf6677729a30f0a3e9ef9955d5a06fb49cf2e0de1a7d7acb024ea5c15fe'],
  ['sbcix', 40000000, '4ac07ca3ba78c6c001ef7b2ab9e924945b99c4a4af6f641572ed0b3dadb53c72'],
  ['sbciy', 40000000, '907a31c301ba0ac29c56f8875443680af6b73e565c69218fd26b406d42d5f615'],
  ['cmpb', 30000000, '85e48e5eecba4bc1a6d7e4786cda3157f32ca28d9083e364ebc9d4c6f400ab38'],
  ['cmpz', 30000000, '920230d0b92c89b29faa38508a2a7a735a57088daf72d5102e687fe07b52f7bd'],
  ['cmpzx', 30000000, 'b09ae9de098f22f48702c7ff9c9b0aafaeb8155aea6471e2a88ab2dd109095ea'],
  ['cmpa', 30000000, 'ff5830394cad3460805f9fec02ef314dfa3ed9d569f52787d98122d10b8fd5f0'],
  ['cmpax', 30000000, '0ad4fbbd61190cae124d6cb1cf52aa073e29a0dc0f527a4e8310c779935a83a5'],
  ['cmpay', 30000000, 'e4c4a01de629aeff6edf62d902ad5e5c1c2ae4f8cbfa8f1cc71a35ee75f4d4f6'],
  ['cmpix', 30000000, '37398363480b51342158bdf09c2c72adca9a05e5c9cd4c6b1093b7c5d07fed6d'],
  ['cmpiy', 30000000, '69cd443d272f030fca64f150c92d9a2be1de1ea6af9870719d184501dd9aca12'],
  ['cpxb', 30000000, '1d2fa266321a9128ee847356cbc2f67aabe3c08e063b6ee01aba517d2cd41778'],
  ['cpxz', 30000000, 'd2efd055b8fa363b3535b49d45ce44f9999eb2fa6e5b399c4c6fc0f1c6d35aa3'],
  ['cpxa', 30000000, 'efb321e9a3c1dea52bfe273b30040640075da4e013a14a4914ab79b596b4b8f9'],
  ['cpyb', 30000000, 'e4a35a75a21588bbf4105cad20e77b8e2966df81e578f0fe275dc7ca3135fe9c'],
  ['cpyz', 30000000, '1818a9f002428bcf9a487ac6829351d893a08cdeeac77a72d8cbc2bdcd98b913'],
  ['cpya', 30000000, 'da96978e591ff59d796d91915f120dbc9f86d9fd3f22f7061032398bd46aacbd'],
  ['bitz', 30000000, '53241c99e50bb5c7b65cd61649ef76f8912f191ec15e021210b5bf982815f047'],
  ['bita', 30000000, '18798a2d3865ad36496e6e7a1e740705e24abbe16ed7a2b70d3acb377c0693e8'],
  ['brkn', 30000000, '36b0cb9a50f2b3b35154ebe8b9bb3b4e1960fa81388925d79896e46d9daeb890'],
  ['rtin', 30000000, '4402871ffc48ad89f23cd724a01be39ba27cafee4df95c9a7434e9814c8ee905'],
  ['jsrw', 30000000, '6a28517881a2891440ec20ed7dcc6430e5b1e13e65f0960751da9dee6210ddfb'],
  ['rtsn', 30000000, 'efc702f34191e140ff9d7243a993bcbf33f3304680105f75d8dce19740cc9093'],
  ['jmpw', 30000000, '36617d6173b094dca5ed77467bbae1d81c9abfeebf9dff8f9b9cda28d58d6949'],
  ['jmpi', 30000000, 'deb45315616dd086fd8184ee0d11b10e595a486606e5db69be2c9b9cd7ae31a7'],
  ['beqr', 30000000, 'f51c564631fe0a1068989ec1085c9eb7c6ed9a67cfeb23526c3e90768f510ae6'],
  ['bner', 30000000, 'd90634ff03710c374fc5a15376d0fecb65176df78b6a7b68da2ca74bccf5e36e'],
  ['bmir', 30000000, 'ee0cfc5452b65373f4169ddcb8c24d6e2d46e8e51ad747ab31198bdbebe9a6a6'],
  ['bplr', 30000000, '87327028177b50310d450a33aa04985bac1e046016de8ec50a723b67befe7caf'],
  ['bcsr', 30000000, 'b3fb414899e54017c77353982698b08ac5ba933c54a6229f006ad10a2f821915'],
  ['bccr', 30000000, '1cdefd877888023ebd0a177e7611ee245df33ac353e23f521de7d4a2008ee297'],
  ['bvsr', 30000000, 'c3fdb768a1397a7b0cc39a99609c93047b5897efa18e7e306d52768ae22af0af'],
  ['bvcr', 30000000, 'f5045486275219106973840fb38ef2e62f0fc014ed6b7f5214c213b077368975'],
  ['nopn', 30000000, '266a468ccb6f18d338778a6531efa64ed676c9e3f3c32e3654fb1d59e4aff871'],
  ['nopb', 30000000, '032c042dd23d19a53d916ca9a2862e643a5de8aff6d3ebee98b97acf384cb4a6'],
  ['nopz', 30000000, '904b315d3a5acbfa0de2052ef7e292c7a0182e56c0225857aa53b939b1d034ab'],
  ['nopzx', 30000000, 'aa7a51f41d15e467cd0239d01763751939dc58b9cb75e296d44b407902d9a762'],
  ['nopa', 30000000, '0d71e315c497aee8b1876eccfdc37fb386287322c1b7b890171041fe2d524ac2'],
  ['nopax', 30000000, '435dfea15b41ad42d74f919be34057de557a6febc16733fd8c85d1b5e6456f24'],
  ['asoz', 30000000, 'b96bb03389aa57500af4a4e245b5fdaa0109e0c9928f5c44bd213083cabcc65e'],
  ['asozx', 30000000, 'a8e6613c312b541213ffada2d84401947f39c38977d1a288ddcd79c8d42d2ccb'],
  ['asoa', 30000000, '84cfa63d1c4c9a596aeb07ef5f749356c055c0adeb78b25a213011a8a96c9af5'],
  ['asoax', 30000000, '75241a7c291e528ed842765c16881801911f34672ca34edecc688224e3f2fead'],
  ['asoay', 30000000, 'b68a98ec043fe2bc6bea8f36ce1243c456c772fa51d900036b6cfb2cd983fa35'],
  ['asoix', 30000000, '52f8220f04b67a6a2ca33fbc431c6f4ffe35c70315ccdb7a39824036cfb47277'],
  ['asoiy', 30000000, '0f3681054a4a29137b96c4fb747d97fa8f4ec09c66a042c0bad623cb14cb747f'],
  ['rlaz', 30000000, 'daca1730de126cb24b417da4eee320ce82fcc8922be488927fd24c69d27b9217'],
  ['rlazx', 30000000, 'a0f0e7ff9659558a1595ef2f50af6e13a99f8d6b79ae140cad5339c5813d28b3'],
  ['rlaa', 30000000, 'e7eb968a59e86f14dc6d800a24bb2a524b634c5c63aa9fab8f1bc683b3b06f5a'],
  ['rlaax', 30000000, 'e22b1ac4e95e57e6d449f60b2134a4475c8b0cef98ad8555471960da2cbc7487'],
  ['rlaay', 30000000, 'aaaff421cef4120c3f1eb6e506d915ba9c2afe4c34998f99721b9938d3694fd3'],
  ['rlaix', 30000000, 'b799919c037cb8d734a9efe6798ee5f2725a693a271bddb873785a71384f37cd'],
  ['rlaiy', 30000000, '3210229446512bea4f536063230c4e61c826dd4994b075bca3df45d08845c791'],
  ['lsez', 30000000, '67f7aa7ccd3180579494d1ebf0b4ed81c4858116a1ae38a7c92674e38a69b5ee'],
  ['lsezx', 30000000, '2a641c61dce49cecb3daeda2433703c959baa4921f9b77a0abb9c39f2b8ca5e0'],
  ['lsea', 30000000, 'b4dfb452aa087a0610d21cd800050017e191a9f2de34f5b791bff6d7cc05f73a'],
  ['lseax', 30000000, 'f78ac638c749cbf2ef34375dfc77e8a73fa4c5100b1187c0b1b89f0e46b43f45'],
  ['lseay', 30000000, '84831456d5f8b92271f18157ea1d56c48c827edb51dc7c0a249036c40ded5bfe'],
  ['lseix', 30000000, '5cadcb3313aac0254b5e1eb0c0ccb33c01de160b12d1caa0ed4aa90242dd7e96'],
  ['lseiy', 30000000, '112848421634dbbc7cefe8dbb7dbfe65e515a011fca57e682089f1717d4e9a1d'],
  ['rraz', 30000000, '033e9adb417f21c63c8280802bf03970d908cef9c98f807ff953d7e4cd7b4918'],
  ['rrazx', 30000000, '0c3422239b414ae0b1671a33b96551e029c1aa3df690a14cf9adc6af9a104c78'],
  ['rraa', 30000000, 'e70364d15e3b65446f11c7e085f0cbe94d45fe383c55a2ca27955eafd49e907a'],
  ['rraax', 30000000, 'e35700c6d90eebce3d1a76b691289ac1ae8cc7d910d84155132ecddab9e17571'],
  ['rraay', 30000000, 'b058d6e99b5af64c818b6905d66ffb0fdded1224483203e9119647f4af152d78'],
  ['rraix', 30000000, '76c532e88eee88eff748dc1c91cefcdde8713c665635177918c440d0475a2fcc'],
  ['rraiy', 30000000, 'f64f40a576b93523cbcbc6a939b436ccb5ecd7ccb219ddb1c80422ca7f57f489'],
  ['dcmz', 30000000, '9b71238c12bb8bc3437fcc81e3563c50dc411eb45ad327fcd327e251d8666bb8'],
  ['dcmzx', 30000000, 'acdeeb7ba08d0ffa9f2f3b695ddd0e63265d7b47e4a5747d9601d185f6b1ff45'],
  ['dcma', 30000000, '3ae09bbe98d09d0b70d31a5fcbe769d9375702c0c4aff8f3bf35cf2cff09e9aa'],
  ['dcmax', 30000000, '619b96f4017282252552295edecb22b07ebedc6c4f77897ee8e13284134b1916'],
  ['dcmay', 30000000, '700bd46e85b995d238456a9a44d7bec4f9104a37aec190597d0929aa94389e12'],
  ['dcmix', 30000000, 'beda2c5d5bfeacb278fa63e0ba034bd56bd85c5c4660d7e39e5b65e5c54317bb'],
  ['dcmiy', 30000000, '8d184365bcf9b023d2e85cfcccb20bb56bf11ca862d12f92d777ae341ae22731'],
  ['insz', 30000000, '9e575350c361bea0ac1bbbeda1e8d5f8485ff3ace20b63228673e90d0ada877f'],
  ['inszx', 30000000, '1a483fe004996ce921aa483dfa381254e3e5d0d478042a22c4a410c0a64ec967'],
  ['insa', 30000000, '0eaa96a902b8c53beec3fcd66364dbcca58961e9829501ca391dd822583b8697'],
  ['insax', 30000000, 'a47bb795812046d0c1b3e40171d7e43ecf3a129d00844afa574dfbfa0aae0672'],
  ['insay', 30000000, '803afbbb68d9c97662fd0debc36c8d17e551878dd1a220899b493fd43c1a3d81'],
  ['insix', 30000000, '99d1b6a90829839361efa4c0394a71e11475053aeb4f773e2d2510dcdefabe63'],
  ['insiy', 30000000, '71fc711b131007c3ea17f662407c4c8c7302a50e568f1cb47fa3643c43cce2a7'],
  ['laxz', 30000000, 'd2a77d7c1f4ef06a52b8ae47b6686b0f15320bfbcdce5a0de5267f5a5e73b0e4'],
  ['laxzy', 30000000, 'b3c992e0f3e1340c1fe6f2cfcf340b36d92bc46700ed80cc3a8075ab7daf8ce5'],
  ['laxa', 30000000, '454430a6fc152c393dd138ebc78dda0a2f95835121d08e169f1e5e48ad7c010e'],
  ['laxay', 30000000, '30a8223cb997f2e64fe2e8f4b5612c7a68f88b44146d7ab5670ad08a2f607113'],
  ['laxix', 30000000, '2266490ba91fc90ab0a47ccd283569863d392fb329667710d34f85ac47e8f787'],
  ['laxiy', 30000000, 'e3bcf8e698f5d1ea3fdd98483d12e95579f83cda265b664391430b02cd4a96fd'],
  ['axsz', 30000000, '32bd90e00fbdd53e592c92977d1283fea46e8ed71ff082783848519dd2ca4ff6'],
  ['axszy', 30000000, '711a473839d317585b9a12adf0e4ae47de9a3656ef8b2a50a1181b103018d2f4'],
  ['axsa', 30000000, '902a786eb009eca1eae54ab49a1551da2dd1903fd62c03b8d2d3e32a37ea5868'],
  ['axsix', 30000000, '4f09233c3243f8a0066d0b56c6007cf656ead71795ef9acb1bc5b7578c6876f0'],
  ['alrb', 30000000, '99ca84703e62ca8591e567a33e2feb2f0725aa618bde96c9db8d6150c0bcdbcf'],
  ['arrb', 30000000, 'ac4bb9967bb0b7f875f3a2898473c499ccd3301ded3959011e26e76e00a316ca'],
  ['aneb', 102000000, '05eef424b07cb2f51681d7e728f798a6b7218b347f53d20f1124eb0ee7509628'],
  ['lxab', 101000000, '201faa84300c6d8b36fb38287cc6462f5c7f32f883526b53e392ec10b15b8262'],
  ['sbxb', 80000000, '842f8935478263908bd08fb615317d17f577a53c11f8e36888fbc034f00eb0f9'],
  ['shaay', 133000000, '3f41698f5659ce0e49118960a1a6973d358330d9fa4357609395f14484984d3f'],
  ['shaiy', 133000000, '11a7250e1c996e5fff0f634d007c0048ccc60e65689ae436661d3aa4fefe6160'],
  ['shxay', 125000000, '40179b0f90c382b0dd9f045b37277e78d48edbf9f435e9f1c56f86f2f2483a2a'],
  ['shyax', 125000000, '4f568d19eef7358dc5b8f6876d1ac7cb99456d8f581f3ddc6066292a7c33f429'],
  ['shsay', 133000000, 'a08ae6f94d8bd9f566d335b7a4ea4fa26fe92330e666c8f2394c02b4f3c2e8f5'],
  ['ancb', 80000000, '25a233c9c7b3e6ad47c87465efced067e6b05b2ec65e018265852aca079b5768'],
  ['lasay', 125000000, 'a13c3948de914632a93e70d8458d0321e9ff0c1edf4f4f8b567a40ee63c5d12d'],
  ['sbcb-eb', 30000000, 'b326daa6783818b98d54ef7f04676919723d1ca8fc5e194e3eba674ed21e4c68'],
  ['trap1', 20000000, '16f08ed85331e16059de35953cc92f233648d8a8e75897eedfabe6e5819cf811'],
  ['trap2', 20000000, 'bb58884009f546e8f82ddc903ae75ad3833ae9be26c06ef323db6b8239340f69'],
  ['trap3', 20000000, '9543c66e9507518f6636da833dfdc023cb85980ca3fbea828fffc7a4509756b3'],
  ['trap4', 20000000, '202ce15837758782a05e642b11f7073b36bb22034f055915b2750f647c0bdd7d'],
  ['trap5', 20000000, '2af83d04766f84900f4bc25365cc4a18771e2570e2b1e49025fa20b6c4a51c84'],
  ['trap6', 20000000, '22e2aa55cc29c9d5bf1e416ff70d9466928b743eaea76905c6fad86419a10247'],
  ['trap7', 20000000, '13ffcd1207a233bfabf7410d95560cb1f10707d928d5d9633fe56d89877243ff'],
  ['trap8', 20000000, 'fa8dad38f8678a111c1735478a369069d86b920cda69e625c6f614ebdca7ac89'],
  ['trap9', 20000000, 'e4b10bdce004632c497a06489363518d1684146e965b0dc6ec9bebeb7d0d8a55'],
  ['trap10', 20000000, '6aeb2db3015efb8c7cc942cd7fcad09161ff93ef54025c01ac8a7b31bd889b34'],
  ['trap11', 20000000, 'ebaf92fa6e04da71a4455abede622e15567534072280839462f28b6409cbbf29'],
  ['trap12', 20000000, '60dc3d960ffaafd15fc05983d10f09cc0c6a059e4a2eb18e802e99636f4ca973'],
  ['trap13', 20000000, '3dc05683899cfcb1a2b4acd1204edef51fa69a0f36482d80af031081ed61c7cf'],
  ['trap14', 20000000, '3baadd99c2139c12bcf4da3952e0c8dedfeeaa9524de4d3d33f1386bfd1cacf0'],
  ['trap15', 20000000, '2176410c85fe82b69b55534b2f2d5d92c4f30c30573d52630fc9ce8c841076fc'],
  ['trap1ane', 20000000, '16c3535761d7ebe8759ed94058940ce7c5e9ec841fe394e43f1bf25aee012467'],
  ['trap2ane', 20000000, 'a88086ed48f32026266a033d576b44cc6231800764ecf6b29a05b45a26db6a5b'],
  ['trap3ane', 20000000, 'ba5fd6f49cce175521b89ab8be2b0922a8aeef455750892eb749a9d6d517be9b'],
  ['trap4ane', 20000000, '4cf31e88c62c015141d5c6a2f7dec537644159160cdfaf311b870e1d42167ff3'],
  ['trap5ane', 20000000, 'aed99c946a2922d9bf016e03ca988e989e3903c6c9892ca1c91f70743b98c044'],
  ['trap6ane', 20000000, '8514dd6be5b3cbc17e5de63bceb59f186b15e69b51913763ec30671b6c5e3bcf'],
  ['trap7ane', 20000000, '043fe60e2e7d80c55145821f29c6e95fa6a338d970f0c419e9c4a6babee0f6e4'],
  ['trap8ane', 20000000, '50ab179dcaa34398700cccc45ed072743cfa2fa02c53b6a84982c0e083b73028'],
  ['trap9ane', 20000000, '4728e7673ac55fdd94db148b8cfea1c1ae7414b781fa32506cc5e4f47ae23ba1'],
  ['trap10ane', 20000000, 'ee84957ba9f6e6730b2f0cac35d9c0a7d04530e717489d6d97c5a858237926e9'],
  ['trap11ane', 20000000, '97b9fcfd84d0f637c7e44dca1c64fbf92d0e22047afbf31eb5a6146b79b15f96'],
  ['trap12ane', 20000000, 'a4f02c2f9684e6cd8bf92f7a0a90c62f6b8172cddfec68b6aaf22e1c01eb4c89'],
  ['trap13ane', 20000000, 'c361a52f4b7acae636bbcc09781caf077ae8182ccbd83c6c41c2a811ad55986b'],
  ['trap14ane', 20000000, '4e0f7a0df996630c4f88913d3c26aede8dc9746f7de5127306de5b9a6cadc1e4'],
  ['trap15ane', 20000000, 'ba5b9d6a30b1f964b9368e19e08f5d3e0cf06c38c1b1ed7257d1b718f380e022'],
  ['trap1lxa', 20000000, '6c796edc2d382ac47ade339d6ac3d163c44e81a6f221e17d3e2ff82af785c7db'],
  ['trap2lxa', 20000000, 'fa9f8d7e0ca01576f36414b452a807d57fa149ecef28a2842dca01fb314c3a3f'],
  ['trap3lxa', 20000000, '0968622fe2fa824047351e6f0d452933121837676dcee7928185e84a242ea637'],
  ['trap4lxa', 20000000, '6621d7e27ba1687ccf7741ee08a364643cab18b19d05af3d9061230c4728a124'],
  ['trap5lxa', 20000000, '3084973192f24f85733366e689b292c5108c93b7714e6e9eabd8f373a27cb50c'],
  ['trap6lxa', 20000000, 'd4a189fe8c666f1192853e1d4eba11f09d76fa2b179530f1b6186a4d9a0f2c43'],
  ['trap7lxa', 20000000, '2df16e0b8678b364d0006590c2513593522d058989e7b14a2837598268d640cd'],
  ['trap8lxa', 20000000, '84d83352b306d11bf1db45c56e1e773578160fac88a26e1a53795eb732f53887'],
  ['trap9lxa', 20000000, '97228cae4c106205ec7ca41b0dd24579a9b67385d25a519bbff744f646438f3a'],
  ['trap10lxa', 20000000, '5bf9917cc6c7a1668ecac3e10aa444340f2260134313082bb0eb790388da11f1'],
  ['trap11lxa', 20000000, 'bd6e537598ad8e83dbe26c2a85626ec358b12131d85b5ffcfa59e72a1dcbc233'],
  ['trap12lxa', 20000000, '31c32fdfdf56141068f67be2b61184d4c7ea914bca74c626a63d6fb67cde1343'],
  ['trap13lxa', 20000000, '08fbe18bf6d553d4f23c9c3a7d8fcb8a8078507ae09c2a7ed79421f8ee4c23c3'],
  ['trap14lxa', 20000000, '8082a845972497b82103d0afe1a43bbe2bc9dac6d4cc489fa3b228484db268d1'],
  ['trap15lxa', 20000000, '2feab852ee9f7bb28c83184135cafaf1dc203a8da559a00cc138e52dec5fa69a'],
  ['trap16', 21000000, 'b2d9755cad64f968e26249cb47db34205f20018c54e5103b91b59fca4745643f'],
  ['trap17', 20000000, '7a3a94f6d5a814f34e936ee046a866556175f3454349ffdcb90a1a78aaa0c4e0'],
  ['branchwrap', 20000000, '92fc6b86fb15cc1b050798f40997eaf38e2f06ee0b43c99eb2fb4f08eacc8f74'],
  ['mmufetch', 20000000, 'a852c83bc64463dc078d686bc57ba78d036bcc27c360eb593c6d1275f7e221d0'],
  ['mmu', 35000000, '522104854b01cc0f01dd3efde5d0dc0ca71184dc6e3bdb912e248ad038507ef7'],
  ['cpuport', 20000000, '896e73e4d0b1f4bfffecf06eb008121d7ff39b1d61ba3b911165304d18245328'],
  ['cputiming', 20000000, 'e6827e116080e1f00c6f629e62aee6aacb5bef1cc7323b6b2cf62b7596754f8b'],
  ['irq', 26000000, '2c7943ff291e7b5197498f77165c1fdce9d92eb731f1c70c7c62841d4ef1ea34'],
  ['nmi', 20000000, '9c28a0e9cec03081ac9c17308c68ecaf48f86c86022b136fd37f8d91205978eb'],
  ['cia1tb123', 20000000, '4dba7cd385dbfa06d8b75a15dce61104602c880a1c65d0e4958a15c0cc0f43d6'],
  ['cia2tb123', 20000000, '18a738f7c8ff4da3b057cddb2f5d03572871994453b89294d0609ea8ef24a016'],
  ['cia1pb6', 20000000, '322ba2e7ada1bb76ef72b916aa87222d0294ac0094e3fb0a6ab291543b537585'],
  ['cia1pb7', 20000000, '2d92273c14051528cb654bd00c0e10b83d3a336293f51e26b84baf0088fdb320'],
  ['cia2pb6', 20000000, '4bbd774244f9dc397d7832eca3c3e1e1c812ca1c3e3c94b7c1fc2373ac5ca495'],
  ['cia2pb7', 20000000, '3e9f0e8381fa22c01094949d59c10eff8705862ec189244e348f205c64b13de4'],
  ['cia1tab', 20000000, 'b6d121755d250754101420a9c0c12709274eff8d1e4448f10f701a9593ad49c8'],
  ['loadth', 20000000, '1d10fb8fefb67f3f42640af9d0da594e0ba7a9a5f44510d2d80cb1d6d1a92587'],
  ['cnto2', 20000000, 'a90c7335a6612d318e629937f9c2a513880d3ee67160fd0aaa462a89e7488d5e'],
  ['icr01', 20000000, '3476c73cd80709cab7fb27d8758ba7439755d502d9b5d9fcd00f454ddcce6070'],
  ['imr', 20000000, '97ad131b3f6a976fcc7612296ab0d82d8eba3c724c994145ae7a5bedb8f2a4d4'],
  ['flipos', 20000000, '97b1fc0068040a0b8ffd549cc0e2c75f90450d6a72a788bc5d1da8ca6d6bc3f7'],
  ['oneshot', 20000000, '1f2085b3ad9900676aec1d96bc495065fc854135febcb44b53f9afe3f36d6381'],
  ['cntdef', 20000000, 'feb685dbf3a55302f896f14b1d49e53487e8b8f4daa0348b7dd5e8312627a203'],
  ['cia1ta', 190000000, '8569c86efe3c35334a99f3cc0401ffc4fc6b8562c52aedaad27657c7e1854db2'],
  ['cia1tb', 80000000, '23139558a34b1ba6f1ecbb7d2e9ffe8ff0feca0ba400d035ff865c917d9d0a7b'],
  ['cia2ta', 75000000, '27f89cdb086ce99a0d05218b0faef6e2d4dd1d1155ca25c77e86550c7b1643df'],
  ['cia2tb', 75000000, 'cb8e2cccbf77206b483e8408195e552f223aa86f175aec9ee99db7b383b958f6'],
];

const BOARD_TESTS = ['mmu', 'mmufetch', 'cpuport'];
const CIA_TESTS = ['irq', 'nmi', 'cia1tb123', 'cia2tb123', 'cia1pb6', 'cia1pb7', 'cia2pb6', 'cia2pb7', 'cia1tab', 'loadth', 'cnto2', 'icr01', 'imr', 'flipos', 'oneshot', 'cntdef', 'cia1ta', 'cia1tb', 'cia2ta', 'cia2tb'];
const CPU_TESTS = TESTS.map(([name]) => name).filter((name) => !BOARD_TESTS.includes(name) && !CIA_TESTS.includes(name));

async function pinned(env: CheckEnv, url: string, hash: string): Promise<Uint8Array> {
  const bytes = await env.fetch(url);
  if (sha256(bytes) !== hash) throw new Error(`${url} is not the file pinned (SHA-256 ${hash})`);
  return bytes;
}

async function runTests(env: CheckEnv, names: readonly string[]): Promise<ItemResult[]> {
  const design = elaborate(await Promise.all(C64_FILES.map(async (file) => ({ file, text: await env.text(file) }))), 'c64(CART = 4)');
  const roms = await Promise.all(ROMS.map(([, file, hash]) => pinned(env, `https://raw.githubusercontent.com/MEGA65/open-roms/${OPEN_ROMS}/bin/${file}`, hash)));
  const loader = prgLoader();
  const items: ItemResult[] = [];
  for (const name of names) {
    const [, cycles, hash] = TESTS.find(([n]) => n === name)!;
    const prg = await pinned(env, `https://svn.code.sf.net/p/vice-emu/code/!svn/bc/${REVISION}/testprogs/general/Lorenz-2.15/src/${name}.prg`, hash);
    const s = new Session(design, wasm);
    ROMS.forEach(([storage], k) => s.load(storage, roms[k]));
    const cart = new Uint8Array(PROGRAM_AT + prg.length);
    cart.set(loader);
    cart.set(prg, PROGRAM_AT);
    cart[LENGTH_AT] = prg.length & 0xff;
    cart[LENGTH_AT + 1] = prg.length >> 8;
    s.load('cartridge', cart);
    // The run stops in the cycle in which the processor writes $D7FF, a register of the SID's.
    const m = s.machine;
    const [access, rw, addr, dout] = [m.signalSlot('board.sid.access'), m.signalSlot('board.cpu.rw'), m.signalSlot('board.cpu.addr'), m.signalSlot('board.cpu.dout')];
    let code: number | null = null;
    let ran = 0;
    while (code === null && ran < cycles) {
      ran += m.run(Math.min(STEP, cycles - ran), [access], () => {
        if (m.signalNumber(rw) === 0 && m.signalNumber(addr) === 0xd7ff) code = m.signalNumber(dout);
        return code !== null;
      });
    }
    const result = code === 0x00 ? 'passed' : code === null ? null : 'failed';
    const failures = result === 'passed' ? [] : [result === 'failed' ? `wrote $${code!.toString(16).toUpperCase()} to $D7FF after ${ran} cycles` : `gave no result in ${cycles} cycles`];
    items.push({ id: name, passed: result === 'passed' ? 1 : 0, total: 1, failures });
  }
  return items;
}

function lorenzCheck(id: string, machine: string, tests: readonly string[], slices: number): Check {
  return {
    id, machine,
    divide: { slices, units: async () => [...tests] },
    async run(env: CheckEnv, units?: readonly string[]): Promise<CheckResult> {
      return { check: this.id, unit: 'test', items: await runTests(env, unitsOfRun(tests, units)) };
    },
  };
}

export const mos6510Lorenz = lorenzCheck('mos6510-lorenz', 'mos6510', CPU_TESTS, 12);
export const c64Lorenz = lorenzCheck('c64-lorenz', 'c64', BOARD_TESTS, 1);
export const mos6526Lorenz = lorenzCheck('mos6526-lorenz', 'mos6526', CIA_TESTS, 4);
