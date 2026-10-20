-- Verified documented fires from data/ground-truth/fires-v1.json.
-- Each row is an article the news matcher accepts against the surviving
-- forest cluster (score >= 0.75). The text is the title plus the article
-- paragraph that names the place. Ids are sha256(url + newline + event_id).
-- Idempotent. A match the news cron already stored is left as it is.
--   npx wrangler d1 execute vn_wildfire --remote --file=<path>
-- Do not apply this file from a pull request.

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_68e82291ce9b2ae50ccd87c118dabbdd', 'det_Terra_20240426T142900Z_228464_1048107', 'evt_4950214c46e0b51e', 'https://vnexpress.net/chay-rung-tren-dinh-tay-con-linh-4739512.html', 'Cháy rừng trên đỉnh Tây Côn Lĩnh', 'VnExpress', '2024-04-26T15:00:38.000Z', 1, 'hoang su phi, vi xuyen', '08', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://vnexpress.net/chay-rung-tren-dinh-tay-con-linh-4739512.html' AND event_id = 'evt_4950214c46e0b51e');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_089951fc8a5aee23a702f8ebe102edbb', 'det_Aqua_20240428T194000Z_103922_1047796', 'evt_1a8043c849944749', 'https://vnexpress.net/chay-400-ha-rung-tram-o-kien-giang-4740257.html', 'Cháy 400 ha rừng tràm ở Kiên Giang', 'VnExpress', '2024-04-29T09:39:46.000Z', 1, 'giang thanh dang chay', '91', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://vnexpress.net/chay-400-ha-rung-tram-o-kien-giang-4740257.html' AND event_id = 'evt_1a8043c849944749');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_276de390a8e7ec8f6fd3ab5458aabf08', 'det_N_20240430T061100Z_187014_1054665', 'evt_aea48980922e57cc', 'https://vnexpress.net/500-nguoi-xuyen-dem-chua-chay-rung-4740604.html', '500 người xuyên đêm chữa cháy rừng', 'VnExpress', '2024-04-30T16:47:37.000Z', 1, 'thanh chuong, nam dan, xuyen dem cuu rung', '40', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://vnexpress.net/500-nguoi-xuyen-dem-chua-chay-rung-4740604.html' AND event_id = 'evt_aea48980922e57cc');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_7f71bdfc66444a1ae74c20d22287c7ec', 'det_Terra_20240506T143700Z_126252_1091426', 'evt_49bad638fdd5cfdb', 'https://thanhnien.vn/khanh-hoa-90-ha-rung-mia-o-txninh-hoa-bi-lua-thieu-rui-185240509113915011.htm', 'Khánh Hòa: 90 ha rừng, mía ở TX.Ninh Hòa bị lửa thiêu rụi', 'Thanh Niên', '2024-05-09T04:56:00.000Z', 1, 'ninh son, ninh son tx ninh', '56', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://thanhnien.vn/khanh-hoa-90-ha-rung-mia-o-txninh-hoa-bi-lua-thieu-rui-185240509113915011.htm' AND event_id = 'evt_49bad638fdd5cfdb');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_aaf229772918b226d3b2c6ae5eb0642b', 'det_N_20240611T062100Z_107174_1055304', 'evt_4caf45510e68ddec', 'https://tuoitre.vn/chay-vuon-quoc-gia-tram-chim-do-co-nguoi-xam-nhap-dung-lua-bat-can-20240611185329298.htm', 'Cháy Vườn quốc gia Tràm Chim: Do có người xâm nhập, dùng lửa bất cẩn', 'Tuổi Trẻ', '2024-06-11T12:34:00.000Z', 1, 'phu duc, tam nong, phu duc huyen tam', '82', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://tuoitre.vn/chay-vuon-quoc-gia-tram-chim-do-co-nguoi-xam-nhap-dung-lua-bat-can-20240611185329298.htm' AND event_id = 'evt_4caf45510e68ddec');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_6a4e4f68ccadf7d31b8a7d41caa656a3', 'det_N_20250321T061800Z_217536_1051749', 'evt_0877529e4717cf48', 'https://thanhnien.vn/chay-lon-20-ha-rung-tai-tuyen-quang-hang-tram-nguoi-dap-lua-trong-dem-185250321233637803.htm', 'Cháy lớn 20 ha rừng tại Tuyên Quang, hàng trăm người dập lửa trong đêm', 'Thanh Niên', '2025-03-21T16:48:00.000Z', 1, 'tuyen quang', '08', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://thanhnien.vn/chay-lon-20-ha-rung-tai-tuyen-quang-hang-tram-nguoi-dap-lua-trong-dem-185250321233637803.htm' AND event_id = 'evt_0877529e4717cf48');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_88c10151eb18522d18638da8564f1aad', 'det_N_20250321T061800Z_217536_1051749', 'evt_0877529e4717cf48', 'https://vnexpress.net/chay-hon-20-ha-rung-o-tuyen-quang-4864450.html', 'Cháy hơn 20 ha rừng ở Tuyên Quang', 'VnExpress', '2025-03-22T03:16:42.000Z', 1, 'hoang khai, yen son boc chay, hoang khai huyen yen, tuyen quang', '08', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://vnexpress.net/chay-hon-20-ha-rung-o-tuyen-quang-4864450.html' AND event_id = 'evt_0877529e4717cf48');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_173542d0bcab145061278f1d9cb65c9e', 'det_N_20250324T065900Z_104134_1039949', 'evt_5bb28b1113a1832e', 'https://tuoitre.vn/chay-rung-tram-o-phu-quoc-khoang-2ha-rung-bi-thiet-hai-20250325142331503.htm', 'Cháy rừng tràm ở Phú Quốc, khoảng 2ha rừng bị thiệt hại', 'Tuổi Trẻ', '2025-03-25T07:50:00.000Z', 0.955, 'bai thom, bai thom phu quoc, phu quoc', '91', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://tuoitre.vn/chay-rung-tram-o-phu-quoc-khoang-2ha-rung-bi-thiet-hai-20250325142331503.htm' AND event_id = 'evt_5bb28b1113a1832e');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_6a12a2a0e9597d9b0432d61737803f82', 'det_N_20250327T183400Z_210290_1042420', 'evt_5ac17cff31439c5c', 'https://nhandan.vn/son-la-chay-rung-trong-dem-thiet-hai-khoang-4ha-post868409.html', 'Sơn La: Cháy rừng trong đêm, thiệt hại khoảng 4ha', 'Nhân Dân', '2025-03-28T10:39:35.000Z', 1, 'chieng pan, yen chau, chieng pan huyen yen', '14', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://nhandan.vn/son-la-chay-rung-trong-dem-thiet-hai-khoang-4ha-post868409.html' AND event_id = 'evt_5ac17cff31439c5c');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_0c147dac7a4dd22993b06ebc3bdae484', 'det_N_20250327T183400Z_210290_1042420', 'evt_5ac17cff31439c5c', 'https://vtv.vn/xa-hoi/huy-dong-hang-tram-nguoi-tham-gia-chua-chay-rung-tai-chieng-pan-20250328215844173.htm', 'Huy động hàng trăm người tham gia chữa cháy rừng tại Chiềng Pằn', 'VTV', '2025-03-28T15:12:28.000Z', 1, 'yen chau, chieng pan', '14', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://vtv.vn/xa-hoi/huy-dong-hang-tram-nguoi-tham-gia-chua-chay-rung-tai-chieng-pan-20250328215844173.htm' AND event_id = 'evt_5ac17cff31439c5c');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_b3b3a78f3b702985958090d7e44e75ad', 'det_N_20250415T065000Z_221693_1065623', 'evt_1555fc36da345692', 'https://vnexpress.net/lien-tiep-chay-rung-o-vung-nui-phia-bac-4874582.html', 'Liên tiếp cháy rừng ở vùng núi phía Bắc', 'VnExpress', '2025-04-16T03:35:58.000Z', 1, 'na sam, thon thanh hao, bac hung, van lang dia phuong, thon, bac hung huyen van', '20', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://vnexpress.net/lien-tiep-chay-rung-o-vung-nui-phia-bac-4874582.html' AND event_id = 'evt_1555fc36da345692');

INSERT INTO news_matches (id, detection_id, event_id, url, title, source, published_at, match_score, place_name, province_code, created_at)
SELECT 'news_eab4521e3580b6af2831a0d33acdebd7', 'det_Terra_20250416T025300Z_220273_1064945', 'evt_975f4dc5884776ef', 'https://vnexpress.net/lien-tiep-chay-rung-o-vung-nui-phia-bac-4874582.html', 'Liên tiếp cháy rừng ở vùng núi phía Bắc', 'VnExpress', '2025-04-16T03:35:58.000Z', 1, 'na sam, thon thanh hao, bac hung, van lang dia phuong, thon, bac hung huyen van', '20', '2026-10-20T00:00:00.000Z'
WHERE NOT EXISTS (SELECT 1 FROM news_matches WHERE url = 'https://vnexpress.net/lien-tiep-chay-rung-o-vung-nui-phia-bac-4874582.html' AND event_id = 'evt_975f4dc5884776ef');
