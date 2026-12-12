# Studio release rollback exercise

The browser exercise for [CAR-363](https://linear.app/caripson/issue/CAR-363) and [CAR-355](https://linear.app/caripson/issue/CAR-355) switches the files served to one disposable staging browser profile. It uses the two compiled editors at the same HTTPS origin and loads the exported package on a second origin from the ZIP's own files.

| Artifact | Verified identity |
| --- | --- |
| Studio staging candidate | `54f4822cf7ce2020f9320a556b5a86b23c16bad3`, editor SHA-256 `bb069e710e44ff7a4d099e7fc8b0bf740cd46ed505e4b423acbd1a28d9758725` |
| Previous encrypted editor | `b1b1c21b64e357222ff97caea360b6483d92f343`, editor SHA-256 `185249db1efef302de5131949bea5e5632d8b941f27499b7769485a25cdfa714`, matching the archived production app build manifest |
| Candidate Player | Runtime descriptor version 1, ID `757fe61623df0dbc47b12faf65012460c5aec182caa127d960b5acd2e2d0360e`, Studio language version 4, physics adapter `planck@1.4.2` |

The candidate was compiled with `VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW=1` and `VITE_VISUAL_NERVE_STUDIO_PREVIEW=1`. The browser opens its encrypted preview at `/app/?studio=1` on the staging origin. The previous editor bundle was built with `VITE_VISUAL_NERVE_BEHAVIORS=1`. The exercise pairs that exact bundle with the older staging HTML so both clients open the ordinary graph at the same origin. Both editor entry hashes were reproduced from Git archives with Node 22.23.5, Hugo 0.148.2 and dependencies from the matching lockfiles. The test only writes synthetic data to a disposable browser profile.

## What the exercise verifies

1. The candidate saves an ordinary graph and a Bouncing ball project in their respective staging stores. Studio exports its saved project and a reviewed Player ZIP.
2. The browser boots the archived editor and verifies the bytes returned for its entry module. The older editor rejects the candidate Studio JSON with an import error, opens and edits the ordinary graph and leaves the ciphertext of the separate Studio record store byte-for-byte identical.
3. While the older app is served, a clean audience origin opens the ZIP's own Player. The Ball's contact Behavior requires source approval, then the hit count increases during playback. The audience origin creates no IndexedDB.
4. The candidate returns, reads the ordinary edit made during rollback, unlocks the existing Studio vault and exports the same Studio content, project identity, chart nodes and connections.

All four steps passed on December 5, 2026 in Chromium (9.2 seconds) and WebKit (12.3 seconds). Both runs verified the same older and candidate editor digests and Player runtime ID. Each run created and verified its own ZIP.

The exercise also passed against the integrated `55dc8990c46c31657f9c9ddd974836af228f9ea7` build in Chromium (8.6 seconds) and WebKit (12.3 seconds), using the same previous encrypted editor. The integrated editor SHA-256 was `9ff9c4aace2f5964d1e8f941ca3f60c1b7a2d6a9c9b7023823bb832287af5ade` and the Player runtime ID was `ef2052d16d5bfcfa9592c936563719d8b11a827d97c42b0a49dc74832b596e22`.

Revision `41d8818a99d0be76e19a90ecdc1c32c5b62d5ff5` passed with the same archived editor in Chromium (10.7 seconds) and WebKit (13.5 seconds). The candidate editor SHA-256 was `a58a541b6ac66edcd265563c739a206d079816ae41cc4d068e6a131b7baf711c` and its Player runtime ID was `39ada874b7bbd7f6e02adc097c1056bb0a90e8e2f7a4d05e4e05f4c131d2cea1`.

Revision `6229bc78ae4c294473b2c7cc5a72ec4150e55611` passed with the archived editor in Chromium (17.0 seconds) and WebKit (14.4 seconds). The candidate editor SHA-256 was `7dd6ea236574aa55e5c5b19f405c1ceced85287f1a08b6d49237c52855e0a855` and its Player runtime ID was `d0b8476d547faaf4ccd83fc45cabc09aff6e76f5c6088f51c3a80edc907cf095`.

Revision `59daafa4b4ad34ce81bab8a34fe6fc1fffc148d5` passed with the archived editor in Chromium (8.2 seconds) and WebKit (11.3 seconds). The candidate editor SHA-256 was `e3c4b24b581ed5eb8c9625a0a73bcffb07cb49a14ce4de9a4949571f083bdeda` and its Player runtime ID was `1b07c677f67f36cb929f0589187f57eec7c016c9cc601260bd41baffe04b05bb`.

Revision `8d219cd213804e646bfbaddf7e1e74fb7ad9d87a` passed with the archived editor in Chromium (9.5 seconds) and WebKit (11.5 seconds). The candidate editor SHA-256 was `2ae2af62ddaf92748827b4abfd9f873b8fa8aa46ba0bb9bbb68f1002bc3b898e` and its Player runtime ID was `6f4806cdc926645d658607b3a945756c52d378712d0dabd8f75916dbd826a512`.

Revision `4e7b4a923ef0423444e58a6b4983bf46ee1d376e` passed with the archived editor in Chromium (9.2 seconds) and WebKit (12.6 seconds). The candidate editor SHA-256 was `0fbf8a712be1ea376ab6733638f5ca438550411a5b7b53c622289523dbc89e2f`. It uses the same content-addressed Player runtime as revision `8d219cd`.

Revision `ba984cdc69d23f0d2f79fcca3624cdb824474744` passed with the archived editor in Chromium (9.2 seconds) and WebKit (10.9 seconds). The candidate editor SHA-256 was `5ecdc21523b3adae98fd47b90ffad5d749efe08f37210fb81f1c97469d2e0a00` and its Player runtime ID was `39e13dda5b6073fa3b0f9eedea3494034e6ef230c26310b3c532a5fa824480ef`.

Revision `94085c0d1d2e2858a53ea9e49ab099723ab09cfc` passed with the archived editor in Chromium (8.3 seconds) and WebKit (10.4 seconds). The candidate editor SHA-256 was `d3b6b0b2ada6bc7c2b4f50438ac0fd7c83956d75dd0fe8346ae0e8b8f65379a1` and its Player runtime ID was `5335743826614f044618bbcc0a2fdbc52d5fd63cff7b298cd3ca41ec8c51b0a5`.

Revision `39082ce2fb099b25b32608d14a56c97c03771077` passed with the archived editor in Chromium (8.4 seconds) and WebKit (12.0 seconds). The candidate editor SHA-256 was `93ca83d4a9139560f10bcf587ba49c0664426941d47959d96712ca7720acf2d9` and its Player runtime ID was `dda1f3800fa76e002ce3dc616dc2fe902e343968978eaa2d02468f8d7f5b6f25`.

Revision `193524ed8f5a9ed8dd268c0f3a17fa64563dc3de` passed with the archived editor in Chromium (7.9 seconds) and WebKit (10.9 seconds). The candidate editor SHA-256 was `4b9e54e0d166b188e76e6323ea28f05bff90fa4e6f086b8518040940d161abaa`. Its Player runtime manifest matched revision `39082ce`, including each file hash.

Revision `7f578aa79d4a64224b17898b18296a7b4804515e` passed with the archived editor in Chromium (9.0 seconds) and WebKit (11.7 seconds). The candidate editor SHA-256 was `0e8c9ab9066ddb8b3b5dd3b9d83de986469392436d65b95613e0bec417d90e60`. Its Player runtime manifest again matched revision `39082ce`, including each file hash.

Revision `5f18e0316730b7c12dd839ea52932e3dca51f0f2` passed with the archived editor in Chromium (9.7 seconds) and WebKit (11.9 seconds). The candidate editor SHA-256 was `7bbdf68d3e62ece3e57e76243737d42fafeba0043257da8d373a5bc3b60b4355`. Its Player runtime manifest matched the [four-browser Player run for revision `39082ce`](studio-player-browser-matrix-39082ce.json), including each file hash.

Revision `d30c501861cfa14cce1d6b85825e2f2bdf4f7ac6` passed with the archived editor in Chromium (9.6 seconds) and WebKit (12.7 seconds). The candidate editor SHA-256 was `9e8def0e19b35f544b582d9dc157ed79df7fd5af82915e046c6d2e38860457dd`. Its Player runtime still matches the recorded `39082ce` manifest.

Revision `d3aa22856cbcd62ae20b04ce7cf7da6b0335f9a2` passed with the archived editor in Chromium (9.7 seconds) and WebKit (14.1 seconds). The candidate editor SHA-256 was `eef28fe8250d4988619ab4f344f589053b2ea89c3bc494e4ad128bbb252739d7`. The packaged runtime matched the [four-browser Player run for this revision](studio-player-browser-matrix-d3aa228.json).

Revision `a9cf6d0e1ce9b4032e16dc39da07b5bc46d4d191` passed with the archived editor in Chromium (12.1 seconds) and WebKit (14.9 seconds). The candidate editor SHA-256 was `2a49fd2161293ea43db7a64a62c85c7d3f863b52e3c8b73c937c9995938a3dff`. The packaged runtime matched the [four-browser Player run for this revision](studio-player-browser-matrix-a9cf6d0.json).

Revision `21a061d1d0938b31a1a5cc3ba8f73ef577d89d4f` passed with the archived editor in Chromium (9.4 seconds) and WebKit (12.2 seconds). The candidate editor entry had the same SHA-256 as `a9cf6d0`. The packaged Player, including the updated focus styling, matched the [four-browser Player run for this revision](studio-player-browser-matrix-21a061d.json).

Revision `66248e5d72aed49daa9440b7204323761e15f05b` passed with the archived editor in Chromium (9.7 seconds) and WebKit (12.6 seconds). The candidate editor SHA-256 was `b851f54fce627dc97184bd9f345ea348542c6e5a32d4531de03e23ab2abefd66`. Its Player runtime manifest matched the [four-browser Player run for revision `21a061d`](studio-player-browser-matrix-21a061d.json), including every file hash.

Revision `e16cbb7e449416e598f7991eaa248461daeac1c4` passed with the archived editor in Chromium (9.4 seconds) and WebKit (13.1 seconds). The candidate editor SHA-256 was `d47938805f24d95c0ebc0b3a987459d0320de770e864f58e866020ebeac212a5`. Both browsers reopened the synthetic encrypted Studio project and played a reviewed ZIP during rollback using the [four-browser Player runtime for this revision](studio-player-browser-matrix-e16cbb7.json).

Revision `25215bfd4c60eba65fdada3f3edae5e63f1aace9` passed with the archived editor in Chromium (8.8 seconds) and WebKit (11.8 seconds). The candidate editor SHA-256 was `61b0a46550789003f9a0aa86760794c729a6bc2f9fc0e0d0318063e32c0a6250`. Both browsers reopened the encrypted Studio project and played a reviewed ZIP during rollback using the [four-browser Player runtime for this revision](studio-player-browser-matrix-25215bf.json).

Revision `aa9d6947342cc79f7759b8e60a54c0e540264908` passed with the archived editor in Chromium (8.8 seconds) and WebKit (11.1 seconds). The candidate editor SHA-256 was `4fa5cd9b915817acea39afaf887c85c7ccb3f8b00d43469ecd0b9b4d6b9b7344`. The packaged manifest, HTML, JavaScript and stylesheet matched the reviewed ZIP from the [four-browser run for revision `25215bf`](studio-player-browser-matrix-25215bf.json) byte for byte.

Revision `eb951201c7d3c307f16618171f16d726bbab036f` passed with the archived editor in Chromium (13.0 seconds) and WebKit (15.9 seconds). The candidate editor SHA-256 was `c23e0df47f3281f57cbbbef0330fbd902a89ef33dd4c4bc4d9603ec883a16059`. Both browsers reopened the synthetic encrypted project and played a reviewed ZIP during rollback. The manifest and runtime files again matched the [four-browser Player run for `25215bf`](studio-player-browser-matrix-25215bf.json) byte for byte.

Revision `16fa58ca062658d0d0f0bc3610659172eef5add7` passed with the archived `b1b1c21` editor in Chromium (10.2 seconds) and WebKit (12.3 seconds). The candidate editor SHA-256 was `5f9243b26a4736f0e5705c94b2c773ca736ce6ee971f35c2b1f398173a94f1f7`. Both browsers reopened the encrypted project and played a reviewed ZIP with the new runtime ID. [Player verification](studio-player-browser-matrix-16fa58c.json)

Revision `988bddf0e244a970ff3f0013b6fb3894ca87bc2c` passed with the same archived editor in Chromium (8.5 seconds) and WebKit (10.7 seconds). The candidate editor SHA-256 was `9842dc6214d8fa8f1eb429957338ddf7874d8838ac2c639881aa1b806d733e5d`. The Player manifest and all of its runtime files matched the reviewed ZIP byte for byte. [Four-browser Player verification](studio-player-browser-matrix-16fa58c.json)

Revision `00852309432d42c606fbe858898febaa0f3ee41c` passed with the archived `b1b1c21` editor in Chromium (8.6 seconds) and WebKit (10.9 seconds). The candidate editor SHA-256 was `37b26f88607f5a0d2159c79acffd3f4d2f5390ce04b0b67cede0739551664202`. Both browsers reopened the encrypted project and played a reviewed ZIP with the new runtime ID. [Four-browser Player verification](studio-player-browser-matrix-0085230.json)

Revision `b6b56a998fd4e296e38725c180c3302c50e3195d` passed with the archived `b1b1c21` editor in Chromium (17.6 seconds) and WebKit (17.6 seconds). The candidate editor SHA-256 was `7bcf109a74148f01fb53534515b8af039ef3f65931057ca23f0d407e24709174`. Both browsers reopened the encrypted project and played a reviewed ZIP with the new runtime ID. [Four-browser Player verification](studio-player-browser-matrix-b6b56a9.json)

Revision `3b5bcae5895282051cd6f9e09e556cc66958cfac` passed with the archived `b1b1c21` editor in Chromium (8.6 seconds) and WebKit (11.2 seconds). The candidate editor SHA-256 was `7de02fbff49925844147a48de75804e809ee1ba29f2b2e390f65b4fd0b9d3e30`. Both browsers reopened the encrypted project and played a reviewed ZIP during rollback. The manifest, HTML, JavaScript and stylesheet matched the reviewed ZIP from `b6b56a9` byte for byte. [Four-browser Player verification](studio-player-browser-matrix-b6b56a9.json)

Revision `30f931bd214b4dc77751cf3bdca07c5af19fe417` passed with the archived `b1b1c21` editor in Chromium (10.4 seconds) and WebKit (12.3 seconds). The candidate editor SHA-256 was `bcf3b9a9b3b9de928f0dcc88e10f77d3a21b2653bd5652c7598f5384f605abc5`. Both browsers reopened the encrypted project and played a reviewed ZIP during rollback. The manifest, HTML, JavaScript and stylesheet matched the reviewed ZIP from `b6b56a9` byte for byte. [Four-browser Player verification](studio-player-browser-matrix-b6b56a9.json)

Revision `ea2077193e139b0af2ba8f5f6a2c951063ae0845` passed with the archived `b1b1c21` editor in Chromium (10.4 seconds) and WebKit (13.0 seconds). The candidate editor SHA-256 was `ade8b9d568a52f4b17a60785da7180c0457d0d2e9fecdb3bf0ab0311a9c3e268`. Both browsers reopened the encrypted project and played a reviewed ZIP with the new Explore controls during rollback. [Four-browser Player verification](studio-player-browser-matrix-ea20771.json)

Revision `721bd0f2b08a0cf2f63d938e668c5e2de73fae91` passed with the archived `b1b1c21` editor in Chromium (8.1 seconds) and WebKit (9.7 seconds). The candidate editor SHA-256 was `c6e8345a1ebab38858c83b7124cb25e4b9c2ab21f1d9359d7fb075df87a8b0e4`. Both browsers reopened the encrypted project and played a reviewed ZIP with the new runtime ID. [Four-browser Player verification](studio-player-browser-matrix-721bd0f.json)

Revision `977c13b83c9033808401f30d79f2371289421c15` passed with the archived `b1b1c21` editor in Chromium (9.2 seconds) and WebKit (11.6 seconds). The candidate editor SHA-256 was `974463c91adae02c9a2eab7d882b51056898c973022a5f02253219217ad20dd9`. The Player manifest and all runtime files matched the reviewed ZIP from `721bd0f` byte for byte. [Exact review and rollback results](studio-player-review-977c13b.json) · [Four-browser Player verification](studio-player-browser-matrix-721bd0f.json)

Revision `64ebd734d7b3374a74cb849388e0c38335245ab3` passed with the archived `b1b1c21` editor in Chromium (9.1 seconds) and WebKit (10.6 seconds). The candidate editor SHA-256 was `480fc1b9a0f94276974fb5eb227aebe2c940433913ee35fb67633f0dd0c3bddb`. Both browsers reopened the encrypted project and played a reviewed ZIP with the new runtime ID. [Four-browser Player verification](studio-player-browser-matrix-64ebd73.json)

Revision `ba3e907441538ec34bd2eaaa771fcfcd6b2606eb` passed with the archived `b1b1c21` editor in Chromium (9.3 seconds) and WebKit (10.9 seconds). The candidate editor SHA-256 was `84128fc56e7a77ee0904b4c4b79b13e9719ebf2fe3fbc34b5a21ed7b9bacf01d`. The Player manifest and all runtime files matched the reviewed ZIP from `64ebd73` byte for byte. [Exact media review and rollback](studio-player-media-review-ba3e907.json) · [Four-browser Player verification](studio-player-browser-matrix-64ebd73.json)

Revision `e9288d139bfa6d0918898e5c836dc2571a076435` passed with the archived `b1b1c21` editor in Chromium (8.6 seconds) and WebKit (10.5 seconds). The candidate editor SHA-256 was `f8de3aeef2661b68884dc00b793bc9adbd1436199a2521406cf8fde41e1be8d3`. Both browsers reopened the encrypted Studio project and played a reviewed ZIP with Player runtime `b012edc9c7dc724f59d0bf2ea8bbc8f08d1fef44a3a25a36a2373b3310427e95`. [Studio release verification](../STUDIO_RELEASE.md)

Revision `af145d1829f31307b08d206eaa08756beebf644a` passed with the archived `b1b1c21` editor in Chromium (9.2 seconds) and WebKit (12.1 seconds). The candidate editor SHA-256 was `20aa3990313ce51cf59c22950847ddd781408554e19596699faefef32fc32b34`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP. The compiled Player runtime matches the verified `e9288d1` runtime byte for byte. [Studio release verification](../STUDIO_RELEASE.md)

Revision `109ce7c53031cfceaf8fd697e2066710360972e0` passed with the archived `b1b1c21` editor in Chromium (11.0 seconds) and WebKit (10.6 seconds). The candidate editor SHA-256 was `162a0024e9cf57df472b7c570101998d5a478933ba14c2aecbd4b14a448b8ee6`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP. The compiled Player runtime matches the verified `e9288d1` runtime byte for byte. [Studio release verification](../STUDIO_RELEASE.md)

Revision `3420991fbe7586a70b4259444989254dba80e81f` passed with the archived `b1b1c21` editor in Chromium (8.8 seconds) and WebKit (10.3 seconds). The candidate editor SHA-256 was `7364904edaaa550be2e23ca785f63a6609969f9ee061ab144676f0206ae3c200`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP using Player runtime `42ef433cd9456d2953808912c293dd93811d85e5c349e6a48337c2511cf7b7dd`. [Four-browser Player verification](studio-player-browser-matrix-3420991.json)

Revision `5dfb05faab86e6f3d5b7a866cb6e20ead0fccef1` passed with the archived `b1b1c21` editor in Chromium (10.6 seconds) and WebKit (16.3 seconds). The candidate editor SHA-256 was `e061d651838c8c578c5d435cfec3d73a6374665d0db95c6840d66f3627745cd7`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP using Player runtime `7eb20770fa96786b939fa2eacd059ac053c62a3960a0ebe619f9cb7e7aec1e72`. [Four-browser Player verification](studio-player-browser-matrix-5dfb05f.json)

Revision `734da4c63ab2f51b53de001bd7aa074efc4a3f86` passed with the archived `b1b1c21` editor in Chromium (9.7 seconds) and WebKit (12.9 seconds). The candidate editor SHA-256 was `0689fa2fae911642243a1055468fcae70380e292097292bd26d15f2b47833d29`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP using Player runtime `df5f4686d117178057e3990876fe775ca4d700e13b6467f2c1df6d422254418e`. [Four-browser Player verification](studio-player-browser-matrix-734da4c.json)

Revision `9ab0f2ace6229b5c337741d92a6867054880f999` passed with the archived `b1b1c21` editor in Chromium (10.7 seconds) and WebKit (15.4 seconds). The candidate editor SHA-256 was `12ea7a7ab108db0b25318f4346687dcb7c26de1353b95f88deca3af262f2d1c0`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP using Player runtime `4584a4493cfe4bb92d62204f2a0c7e18d30e1c0a599c8bbcb2f5f8e73d1f4cca`. [Four-browser Player verification](studio-player-browser-matrix-9ab0f2a.json)

Revision `b6ed297884279cbc2aa17bc2b24da99d87785a08` passed with the archived `b1b1c21` editor in Chromium (9.1 seconds) and WebKit (12.1 seconds). The candidate editor SHA-256 was `f0290b61d1c879034e280c721bcb5e40fc48a0c4772fb796c5d2268893961b5a`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP using Player runtime `00f4fde89b2cd0ec1a05db3dbee3d5f27866a25947f9dd5b55f0dcc2dc0da16e`. [Four-browser Player verification](studio-player-browser-matrix-b6ed297.json)

Revision `f5f8b44ad202701ca0d61e44092e9a80746158bc` passed with the archived `b1b1c21` editor in Chromium (9.0 seconds) and WebKit (10.6 seconds). The candidate editor SHA-256 was `99db9f3ac69ce29123fc03aa5daf77377d6fc8a6e9960d52bbe5feb9c19b6725`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP using Player runtime `29433af3a1b42b17579f947e251c827fde7195cb00c9b7e00a3566f12f03a7db`. [Four-browser Player verification](studio-player-browser-matrix-f5f8b44.json)

Revision `1d504f564713cfecb9295fb1174f0857028e009e` passed with the archived `b1b1c21` editor in Chromium (9.8 seconds) and WebKit (11.0 seconds). The candidate editor SHA-256 was `b4d65d316046a0d21e5e03cece5723071d96aa6eb4274074647cc2d0b5f6895f`. Both browsers recovered the encrypted Studio project and played a reviewed ZIP using Player runtime `5d8abad38b1e33ea4ce86caeb2514d99c54c0f227f1fca08e8de1ac8476b3e57`. [Four-browser Player verification](studio-player-browser-matrix-1d504f5.json)

Revision `af6418f75bffcb10ca06220009ada6264292f14e` passed with the archived `b1b1c21` editor in Chromium (9.1 seconds) and WebKit (12.1 seconds). The candidate editor SHA-256 was `28ceb81e71f8c6305e8186e639d3fe1585c5ee0a3a8cf681cc29d11d06aed783`. Both browsers preserved ordinary diagram editing during rollback, played a reviewed ZIP using Player runtime `ee1f90b519dc45c71d93b7cd660d0182a6c0a0994d72e923e8305a4fd0d50029`, and recovered the encrypted Studio project after restoring the candidate. [Player verification](studio-player-browser-matrix-4375673.json) · [Native Safari verification](studio-player-native-safari-4375673.json)

Revision `574be96a7b00e4b5aa00670889c06f029ef00d77` passed with the archived `b1b1c21` editor in Chromium (9.1 seconds) and WebKit (12.0 seconds). The candidate editor SHA-256 was `30253eb468919f8bc9887aab343adc88659034b1ff234eebc878c074f6651e34`. Both browsers verified their own Player ZIP with runtime ID `ee1f90b519dc45c71d93b7cd660d0182a6c0a0994d72e923e8305a4fd0d50029` and reopened the same encrypted Studio project after the rollback.

Revision `a0725328f7f33c7db727ead6d2f877d0ef9de2f6` passed with the archived `b1b1c21` editor in Chromium (8.5 seconds) and WebKit (10.6 seconds). The candidate editor SHA-256 was `3206e2c7e2985b5fb846495e477738252ec14f4bd52cc383556427ec39b9eef6`. Both browsers verified their exported Player ZIP with runtime ID `ee1f90b519dc45c71d93b7cd660d0182a6c0a0994d72e923e8305a4fd0d50029` and reopened the same encrypted Studio project after the rollback.

Revision `a504689908b4d7c5c47b51edd912123fba4fd92c` passed with the archived `b1b1c21` editor in Chromium (12.0 seconds) and WebKit (13.4 seconds). The candidate editor SHA-256 was `fb762d6b48af279bad34f48319a63a4f110a697ee8d03beaf9699e6307ca3c4b`. Both browsers verified their exported Player ZIP with runtime ID `ee1f90b519dc45c71d93b7cd660d0182a6c0a0994d72e923e8305a4fd0d50029` and reopened the same encrypted Studio project after the rollback.

Revision `69b38ddbd63dac9ae562ac0699d7fc7eb8a4f4e8` passed with the archived `b1b1c21` editor in Chromium (12.7 seconds), Firefox (17.1 seconds), and WebKit (13.9 seconds). The candidate editor SHA-256 was `e2277fd7fb663e5b9ac4891f9f1318cc85512c045c76557df52ca0c90d17fcfe`. All three browsers preserved ordinary diagram editing during rollback, played their own ZIP with Player runtime `cbce469fbce1b305ab3b03509869e55530ea320c4aa8624b92d6358dac879175`, and reopened the same encrypted Studio project after restoring the candidate. [Studio release verification](../STUDIO_RELEASE.md)

Revision `4f568b7230c103aee9776c59e3f3782a2177b443` passed with the archived `b1b1c21` editor in Chromium (9.3 seconds), Firefox (14.2 seconds), and WebKit (12.2 seconds). The candidate editor SHA-256 was `b1f90544dac489cc55b0ac5f9bdd723a0aa954f146ebf247d0cf80e89ae75870`. All three browsers preserved ordinary diagram editing during rollback, played their own ZIP with Player runtime `cbce469fbce1b305ab3b03509869e55530ea320c4aa8624b92d6358dac879175`, and reopened the same encrypted Studio project after restoring the candidate. [Studio release verification](../STUDIO_RELEASE.md)

Revision `de90957de792dea227a976f8ce61b0275fe35d86` passed with the archived `b1b1c21` editor in Chromium (10.1 seconds), Firefox (14.2 seconds), and WebKit (12.4 seconds). The candidate editor SHA-256 was `b1c67acb6c9f78b56ce25433ec756ec1989212a0beda96c0ed33c4b0c813aab4`. All three browsers preserved ordinary diagram editing during rollback, played their own ZIP with Player runtime `cbce469fbce1b305ab3b03509869e55530ea320c4aa8624b92d6358dac879175`, and reopened the same encrypted Studio project after restoring the candidate. [Studio release verification](../STUDIO_RELEASE.md)

Revision `10e8e112b1fadd17ac6b03913bde02f4fa2e0823` passed with the archived `b1b1c21` editor in Chromium (8.9 seconds), Firefox (13.8 seconds), and WebKit (11.4 seconds). The candidate editor SHA-256 was `39dcbcd434053b6a259c00708a8c33c07ea27b48f7449ffe5b977ab10f6165f5`. All three browsers preserved ordinary diagram editing during rollback, played their own ZIP with Player runtime `cbce469fbce1b305ab3b03509869e55530ea320c4aa8624b92d6358dac879175`, and reopened the same encrypted Studio project after restoring the candidate. [Studio release verification](../STUDIO_RELEASE.md)

Revision `4388683ebc365d71a720792340f507396285ec70` passed with the archived `b1b1c21` editor in Chromium (12.5 seconds), Firefox (18.2 seconds), and WebKit (14.8 seconds). The candidate editor SHA-256 was `332115a76cfddb4653bafe9828a3a9978f140e882ea9a4c311beaab5f1d7b6ac`. All three browsers preserved ordinary diagram editing during rollback, played their own ZIP with Player runtime `ae2d2187fffc9bb907ae0915c4e8936bf0c76aa97cda8e3eca2660564d252156`, and reopened the same encrypted Studio project after restoring the candidate. [Studio release verification](../STUDIO_RELEASE.md)

Revision `47cddde94e695f3b93b5165bd0f180ffec62e090` passed with the archived `b1b1c21` editor in Chromium (15.5 seconds), Firefox (23.0 seconds), and WebKit (18.4 seconds). The candidate editor SHA-256 was `caf900025969cb22e38a20180777aeee984be0af306c2d79d9a962e10dfc1643`. All three browsers preserved ordinary diagram editing during rollback, played their own ZIP with Player runtime `ae2d2187fffc9bb907ae0915c4e8936bf0c76aa97cda8e3eca2660564d252156`, and reopened the same encrypted Studio project after restoring the candidate. [Studio release verification](../STUDIO_RELEASE.md)

Revision `4722ea4a51c501f2d94b95f03f10be66e281c079` passed with the archived `b1b1c21` editor in Chromium (19.2 seconds), Firefox (27.2 seconds), and WebKit (19.5 seconds). The candidate editor SHA-256 was `cfe05487bf0f804c4d215d051e0ef46f61d3dfdd70e606d41c9aefe5b61a46ca`. All three browsers preserved ordinary diagram editing during rollback, played their own ZIP with Player runtime `ae2d2187fffc9bb907ae0915c4e8936bf0c76aa97cda8e3eca2660564d252156`, and reopened the same encrypted Studio project after restoring the candidate. [Studio release verification](../STUDIO_RELEASE.md)

## Reproduce

Use the static staging artifact for the candidate and an archived static root for the earlier editor. Each directory provides `app/index.html` and `editor/app.js`; the candidate also provides `player-runtime/`. To rebuild either artifact from its revision, extract with `git archive` into a disposable directory, install the revision's locked frontend dependencies with `npm ci`, run its frontend asset preparation and build with the flags above, then render Hugo with `HUGO_PARAMS_ENVIRONMENT=staging` and base URL `https://visualnerve.caripson.com/`. For the candidate set `HUGO_STUDIO_PREVIEW=1` at render time. The archived installer and bridge binaries are not needed for this exercise.

```bash
cd frontend
export VN_STUDIO_ROLLBACK_CANDIDATE_DIR=/absolute/path/to/candidate/public
export VN_STUDIO_ROLLBACK_OLDER_DIR=/absolute/path/to/older/staging-root
npx playwright test -c playwright.studio-rollback.config.ts --browser chromium
npx playwright test -c playwright.studio-rollback.config.ts --browser webkit
```

The [browser test](../../frontend/tests/e2e/studio-release-rollback.spec.ts) accepts only the recorded older editor SHA-256 and includes the actual editor digests, ZIP digest and runtime ID in its report. It restarts the browser with the same disposable profile at each revision change to fetch the archived modules. The fixture blocks service workers, serves the static files with `Cache-Control: no-store` and intercepts all HTTP traffic. The production deployment still needs its own live release, cache and service-worker checks.
