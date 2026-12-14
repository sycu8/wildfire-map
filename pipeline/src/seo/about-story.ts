// Public screenshots captured on 13 Dec 2026. The ranger screen uses sample data.
const images = {
  1: { name: "01-ban-do", width: 2700, height: 1770, previews: [800, 1440],
    vi: "Bản đồ 24 giờ ngày 13/12/2026. Các số trong vòng tròn cho biết số điểm nhiệt trong từng cụm. Màu nền thể hiện cấp nguy cơ theo địa bàn.",
    en: "The 24-hour map on 13 December 2026. Circles count hotspots in a cluster. Shading shows local risk levels." },
  2: { name: "02-diem-nhiet", width: 2652, height: 1362, previews: [800, 1440],
    vi: "Gia Lai, 13/12/2026. Nút Xác minh mở biểu mẫu để người dân bổ sung thông tin.",
    en: "Gia Lai, 13 December 2026. Choose Xác minh to share what you saw." },
  3: { name: "03-ghi-nhan", width: 1520, height: 2300, previews: [],
    vi: "Tọa độ được lấy từ điểm đã chọn. Người gửi tự điền thời gian, mô tả và chọn loại nguồn nhiệt.",
    en: "The selected coordinates carry over. Enter your observation time, description and the type of heat source." },
  4: { name: "04-ho-so", width: 1920, height: 740, previews: [800],
    vi: "Hồ sơ núi Vũng Chua. Dòng màu vàng cho biết mức độ xác minh và giới hạn của vị trí tham khảo.",
    en: "The Vũng Chua case. The yellow label explains how the case was checked and how to interpret its location." },
  5: { name: "05-ve-tinh", width: 1920, height: 2192, previews: [800, 1440],
    vi: "Ảnh Sentinel-2 ngày 20/6 và 28/9/2026. Trong hồ sơ, bạn có thể chuyển sang Landsat 8/9 để xem thêm.",
    en: "Sentinel-2 images from 20 June and 28 September 2026. Open the case to switch to Landsat 8/9." },
  6: { name: "06-kiem-lam-demo", width: 1132, height: 1200, previews: [],
    vi: "Màn hình kiểm lâm với dữ liệu mẫu. Trong ví dụ này, người duyệt chọn đốt rơm rạ sau khi đối chiếu tài liệu.",
    en: "Ranger screen with sample data. The reviewer selects rice straw burning after checking the documentation." },
  7: { name: "07-theo-doi", width: 1172, height: 1400, previews: [],
    vi: "Chọn theo dõi phường Quy Nhơn Nam, tỉnh Gia Lai. Thông báo trình duyệt chỉ bật khi bạn đồng ý.",
    en: "Following Quy Nhơn Nam in Gia Lai. Browser notifications require your consent." },
  8: { name: "08-can-cu", width: 1880, height: 408, previews: [],
    vi: "Bạn có thể mở từng bài báo và thông tin từ cơ quan chức năng ngay trong hồ sơ.",
    en: "The case links to the original news coverage and information from the authorities." },
};

type Language = "vi" | "en";

function figure(id: keyof typeof images, lang: Language) {
  const { name, width, height, previews } = images[id];
  const url = (size: number) => `/assets/about-20261213/${name}-${size}.webp`;
  const variants: number[] = previews.length ? [...previews] : [width];
  const sources = variants.map(w => url(w) + " " + w + "w").join(", ");
  const zoom = lang === "vi" ? "Phóng to" : "Enlarge";
  return `<figure${id === 5 ? ' class="story-satellite"' : ""}>
    <a class="story-image" href="${url(width)}" aria-label="${zoom} · ${images[id][lang]}">
      <img src="${url(variants[0])}" srcset="${sources}" sizes="(max-width: 760px) 94vw, 960px"
           width="${width}" height="${height}" decoding="async" loading="lazy" alt="${images[id][lang]}" />
      <span aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10" cy="10" r="7"/><path d="M10 6v8m-4-4h8m1 1 7 7"/></svg>${zoom}</span>
    </a>
    <figcaption>${images[id][lang]}</figcaption>
  </figure>`;
}

export function storyVi() {
  return `
    <div class="story">
      <p class="story-date"><time datetime="2026-12-13">13 tháng 12, 2026</time> · Chuyện mình làm FireTrace</p>
      <p>Ngồi tìm hiểu một hồi mới thấy có khá nhiều cách, từ ảnh vệ tinh, thiết bị cảm biến đặt trong rừng đến tin báo của kiểm lâm và người dân địa phương. Điều mình bất ngờ là có cả những bộ dữ liệu vệ tinh mà ai cũng có thể dùng miễn phí.</p>
      <p>Chợt nghĩ, dữ liệu có sẵn rồi, sao mình không thử gom lại trên một bản đồ, đối chiếu với những gì xảy ra ở địa phương, để cả người dân lẫn kiểm lâm có thêm một nguồn tham khảo? Thế là mình bắt tay vào làm <a href="/">FireTrace</a>.</p>
      <h2>Chấm đỏ ấy có phải là cháy rừng?</h2>
      <p>Ban đầu mình nghĩ đơn giản lắm. Lấy dữ liệu từ NASA, đưa lên bản đồ, chấm chấm mấy cái điểm đỏ là xong.</p>
      <p>Làm rồi mới thấy một chấm đỏ có thể là cháy rừng, cũng có thể là đốt rơm rạ, đốt thực bì, đốt rác hay nguồn nhiệt từ một nhà máy.</p>
      ${figure(1, "vi")}
      <p>Lúc mình chụp màn hình này, <a href="https://forum.earthdata.nasa.gov/viewtopic.php?t=5155">NASA FIRMS</a> có 16 điểm, <a href="https://v2.pcccr.vn/">PCCCR</a> có 72. Hai bên trùng 15 điểm nên bản đồ còn 73. Một vụ cháy có thể được nhiều vệ tinh ghi nhận, có khi qua vài lượt trong ngày. <strong>Vậy trong 73 điểm nhiệt ấy, có bao nhiêu vụ cháy rừng?</strong></p>
      <h2>Nếu bạn biết chỗ này</h2>
      <p>Mình hình dung thế này. Một người sống gần rừng mở bản đồ lên, nhìn một cái là biết khu vực đó hôm nay bà con vừa gặt xong, đang đốt rơm. Cũng có khi họ nhìn thấy khói ở một nơi mà trên bản đồ chưa có chấm nào.</p>
      <p>Chẳng hạn, ở Gia Lai, vệ tinh NOAA-21 ghi nhận điểm dưới đây lúc 13 giờ 41. Chỉ nhìn tọa độ thì mình chưa biết ở đó đang xảy ra chuyện gì.</p>
      ${figure(2, "vi")}
      <div class="story-pair">
        <div>
      <p>Nếu bạn ở gần và có thông tin, bấm <strong>Xác minh</strong>. FireTrace điền sẵn tọa độ. Còn giờ quan sát thì mình để bạn tự điền. Vệ tinh đi qua lúc 13 giờ 41, còn bạn có thể đã thấy khói từ 13 giờ 20.</p>
      <p>Bạn cứ kể đúng điều mình nhìn thấy. “Từ cầu nhìn lên, tôi thấy khói phía sau đồi, gần đường vào làng. Đứng đây không thấy lửa.” Chỉ riêng chi tiết cây cầu đã giúp người đọc hình dung bạn đang nhìn từ đâu.</p>
      <p>Chưa rõ nguyên nhân thì cứ chọn <strong>Chưa xác định</strong>. Có ảnh chụp từ chỗ an toàn, bạn có thể đính kèm. Nếu bản đồ chưa hiện điểm, vẫn có thể <a href="/ghi-nhan">gửi ghi nhận riêng</a>.</p>
      <p class="about-safety"><strong>Nếu thấy cháy, hãy đến nơi an toàn và gọi <a href="https://hocvienpccc.bocongan.gov.vn/blog/tra-vinh-thuc-tap-phuong-an-chua-chay-rung-phong-ho_5052">114</a> ngay.</strong> Đừng đợi FireTrace phản hồi hoặc đi gần hơn để chụp ảnh.</p>
        </div>
        ${figure(3, "vi")}
      </div>
      <h2>Ai đọc ghi nhận mình vừa gửi?</h2>
      <p>Hiện mình đang thí điểm khâu duyệt ở <strong>Gia Lai</strong>. Khi có ghi nhận gắn với một điểm nhiệt, quản trị viên và kiểm lâm được phân công địa bàn có thể thấy thông báo ở biểu tượng chuông. Nếu đã đăng ký, họ cũng nhận được thông báo qua trình duyệt.</p>
      <div class="story-pair">
        <div>
      <p>Mình tách việc duyệt nội dung khỏi việc kết luận có cháy rừng. Một bức ảnh khói hoàn toàn có thể là ảnh thật, nhưng sau khi hỏi lại mới biết bà con đang đốt rơm.</p>
      <p>Người duyệt đối chiếu giờ, địa điểm và tài liệu gốc. Để kết luận, cần thông tin chính thức, biên bản kiểm tra hoặc hai nguồn độc lập phù hợp. Hai tờ báo cùng dẫn một thông báo thì vẫn chỉ tính một nguồn.</p>
      <p>Thiếu căn cứ, hồ sơ có thể để lại chờ. Nếu có thông tin làm thay đổi kết luận, người duyệt có thể thu hồi và ghi lý do vào lịch sử.</p>
        </div>
        ${figure(6, "vi")}
      </div>
      <p>Trên hồ sơ, <strong>“Đã duyệt theo nguồn”</strong> nghĩa là người duyệt đã đối chiếu tài liệu và bạn có thể đọc lại căn cứ. FireTrace chỉ gắn nhãn <strong>“Đã xác minh thực địa”</strong> khi hồ sơ có biên bản kiểm tra tại chỗ.</p>
      ${figure(4, "vi")}
      <h2>Nhìn lại một vụ cháy ở núi Vũng Chua</h2>
      <p>Ngày 27/8/2026, một vụ cháy xảy ra ở núi Vũng Chua, <a href="/vu-viec/history-2026-08-27-52-quy-nhon-nam">phường Quy Nhơn Nam, Gia Lai</a>. Mở hai ảnh Sentinel-2, bạn sẽ thấy một mảng nâu trên sườn núi, sát khu dân cư. Nhìn ảnh, mình cũng muốn khoanh mảng ấy lại rồi tính xem đã cháy bao nhiêu héc-ta.</p>
      ${figure(5, "vi")}
      <p>Nhưng hai ảnh cách nhau hơn ba tháng. Trong khoảng ấy, cây cối còn thay đổi theo mùa. Màu cam trên bản đồ nhỏ đánh dấu nơi chỉ số cháy trên ảnh thay đổi mạnh. Khoanh hết vùng cam để tính thiệt hại sẽ rất dễ nhầm.</p>
      <p>Theo kết quả đo tại hiện trường mà <a href="https://new.baogialai.com.vn/hoan-tat-cong-tac-kiem-tra-do-dac-hien-truong-vu-chay-rung-tren-nui-vung-chua-post596518.html">Báo Gia Lai</a> dẫn lại, vùng cháy rộng <strong>4,23 ha</strong>. Trong đó 1,99 ha thuộc quy hoạch phòng hộ, 2,24 ha nằm ngoài quy hoạch lâm nghiệp. Ngay cả con số 4,23 ha cũng cần đọc kèm phần giải thích ấy.</p>
      ${figure(8, "vi")}
      <p>Điều dễ nhầm ở đây là địa phương đã đo đạc rồi, còn căn cứ FireTrace có trong tay là bài báo dẫn lại kết quả. Vì vậy, mình giữ nhãn <strong>đã duyệt theo nguồn</strong> để bạn biết kết luận dựa vào đâu.</p>
      <h2>Cánh rừng gần nhà bạn thì sao?</h2>
      <div class="story-pair">
        <div>
      <p>Bạn có thể <a href="/theo-doi">theo dõi một tỉnh, xã hoặc phường</a> để nhận cập nhật khi hồ sơ thay đổi. Mình muốn người sống gần rừng và anh chị kiểm lâm có thêm một chỗ để đối chiếu thông tin. FireTrace là dự án cộng đồng, chỉ cung cấp thông tin tham khảo. Khi có cảnh báo của địa phương, bạn hãy làm theo hướng dẫn của cơ quan chức năng.</p>
      <p>“Vào rừng lấy đâu ra mạng?” Câu này mình cũng nghĩ đến. Có sóng 4G, 5G thì dùng điện thoại được. Trạm nào có đường truyền vệ tinh như Starlink thì có thêm một cách kết nối. Ở đoạn mất sóng, bạn phải đợi có mạng mới gửi được ghi nhận. Các anh chị hay đi tuần rừng thường chuyển tin cho nhau bằng cách nào những lúc ấy?</p>
        </div>
        ${figure(7, "vi")}
      </div>
      <p>Dự án còn nhiều việc phải làm, nhất là bổ sung dữ liệu lịch sử và kiểm tra xem vị trí trên bản đồ có khớp với thực địa hay không. Nếu bạn nhớ một vụ cháy gần nhà, thử <a href="/vu-viec?layer=source">tìm lại trên FireTrace</a> giúp mình. Nếu thiếu một vụ hoặc ghi nhầm tên núi, bạn có thể gửi mình tên địa phương, ngày xảy ra và đường dẫn nguồn nếu có.</p>
      <p><strong>Mình rất mong tìm được thêm những người cùng quan tâm đến dự án này.</strong></p>
      <p>Nếu bạn làm kiểm lâm, lâm nghiệp, GIS, viễn thám hoặc có ảnh vệ tinh, dữ liệu ranh giới rừng được phép chia sẻ, mình rất mong được <a href="#contact-vi">trao đổi với bạn</a> và cùng đối chiếu thử một vụ cụ thể. Các bạn làm công nghệ cũng có thể góp mã nguồn trên <a href="https://github.com/sycu8/wildfire-map">GitHub</a>.</p>
      <p>Nếu thấy dự án hữu ích, nhờ bạn chia sẻ <a href="/">chayrung.vn</a> với những người có thể cần đến nó. Biết đâu một lúc nào đó, một thông tin nhỏ được chia sẻ đúng lúc lại giúp giữ được một cánh rừng.</p>
    </div>`;
}

export function storyEn() {
  return `
    <div class="story">
      <p class="story-date"><time datetime="2026-12-13">13 December 2026</time> · Why I built FireTrace</p>
      <p>I started looking into satellite imagery, sensors in the forest and reports from residents and rangers. I was surprised to find out how much satellite data anyone can use for free.</p>
      <p>Why not put it all on one map and compare it with what people actually see on the ground? That could give both residents and forest rangers another way to check what’s happening. That’s how I got started on <a href="/">FireTrace</a>.</p>
      <h2>Is that red dot a forest fire?</h2>
      <p>At first I thought it would be easy. Get the data from NASA, put some red dots on a map and call it a day.</p>
      <p>Then I learnt that a dot could mean a forest fire, but it might also come from burning rice straw, clearing vegetation, burning rubbish or heat from a factory.</p>
      ${figure(1, "en")}
      <p>When I took this screenshot, <a href="https://forum.earthdata.nasa.gov/viewtopic.php?t=5155">NASA FIRMS</a> showed 16 hotspots and <a href="https://v2.pcccr.vn/">PCCCR</a> showed 72. Fifteen appeared in both, leaving 73 on the map. A satellite can also pick up the same fire on several passes. <strong>How many forest fires do those 73 hotspots represent?</strong> That’s where local knowledge comes in.</p>
      <h2>If you know this place</h2>
      <p>Imagine someone who lives near the forest opening the map. They might immediately recognise a field where neighbours are burning rice straw after the harvest. Or they might see smoke rising from a spot where the map shows nothing yet.</p>
      <p>Take the hotspot below, picked up by NOAA-21 at 1:41 pm in Gia Lai. The coordinates alone can’t tell me what happened there.</p>
      ${figure(2, "en")}
      <div class="story-pair">
        <div>
      <p>If you know something about this spot, choose <strong>Verify</strong>. FireTrace fills in the coordinates. You enter the time you saw something. The satellite passed at 1:41 pm, but you might have seen smoke as early as 1:20.</p>
      <p>Just describe what you saw. “From the bridge I can see smoke behind the hill near the road into the village. I can’t see flames from here.” Even a single landmark like the bridge tells the reader where you were looking from.</p>
      <p>If you’re unsure, choose <strong>Unknown</strong>. You can attach a photo taken from somewhere safe. No dot on the map yet? You can still <a href="/ghi-nhan">send a separate report</a>.</p>
      <p class="about-safety"><strong>If you see a fire in Vietnam, get to safety and call <a href="https://hocvienpccc.bocongan.gov.vn/blog/tra-vinh-thuc-tap-phuong-an-chua-chay-rung-phong-ho_5052">114</a> immediately.</strong> Don’t wait for a reply or move closer for a photo.</p>
        </div>
        ${figure(3, "en")}
      </div>
      <h2>Who reads my report?</h2>
      <p>We’re piloting report review in <strong>Gia Lai</strong>. When someone sends information about a hotspot, administrators and rangers assigned to the area see an alert under the bell icon. Those who opted in also receive a browser notification.</p>
      <div class="story-pair">
        <div>
      <p>Approving a report and confirming a forest fire are separate decisions. A genuine photo of smoke might turn out to show someone burning rice straw.</p>
      <p>Reviewers check the time, location and original evidence. A decision requires an official source, an inspection record or two independent sources that agree. Two papers quoting the same announcement count as one.</p>
      <p>If there’s too little evidence, the case can wait. A reviewer can withdraw a decision and record the reason if new information changes it.</p>
        </div>
        ${figure(6, "en")}
      </div>
      <p><strong>Reviewed against sources</strong> means you can read the documents a reviewer checked. FireTrace reserves <strong>Field verified</strong> for cases with a record of an on-site inspection.</p>
      ${figure(4, "en")}
      <h2>What happened on Vũng Chua Mountain?</h2>
      <p>On 27 August 2026, a fire broke out on Vũng Chua Mountain in <a href="/vu-viec/history-2026-08-27-52-quy-nhon-nam">Quy Nhơn Nam, Gia Lai</a>. Compare the Sentinel-2 images and you’ll see a brown patch on the slope beside the neighbourhood. My first instinct was to outline it and count the hectares.</p>
      ${figure(5, "en")}
      <p>More than three months separate these images. Vegetation also changes with the seasons. Orange on the small map marks a large change in the satellite burn index. Counting every orange pixel as damage could be misleading.</p>
      <p><a href="https://new.baogialai.com.vn/hoan-tat-cong-tac-kiem-tra-do-dac-hien-truong-vu-chay-rung-tren-nui-vung-chua-post596518.html">Báo Gia Lai</a> reported that surveyors measured a burned area of <strong>4.23 hectares</strong>. Of that, 1.99 hectares were in a protection forest planning zone and 2.24 outside forestry planning zones. That distinction matters when reading the total.</p>
      ${figure(8, "en")}
      <p>The local team surveyed the site. What FireTrace has is the newspaper’s account of those measurements. That’s why the case still says <strong>Reviewed against sources</strong>.</p>
      <h2>What about the forest near you?</h2>
      <div class="story-pair">
        <div>
      <p>You can <a href="/theo-doi">follow a province, commune or ward</a> for updates to cases. I want people near forests and the rangers who look after them to have another place to compare notes. FireTrace is a community reference. Follow official instructions when local authorities issue a warning.</p>
      <p>What if there’s no signal in the forest? A phone works where there’s 4G or 5G. Stations with a satellite connection such as Starlink have another option. Without a connection, you’ll need to wait until you’re back online to send a report. If you patrol these routes, how do you usually get word out?</p>
        </div>
        ${figure(7, "en")}
      </div>
      <p>There’s plenty left to do, especially filling gaps in the historical record and checking locations against what happened on the ground. If you remember a fire near home, try <a href="/vu-viec?layer=source">finding it on FireTrace</a>. If a case is missing or a mountain is misnamed, please send me the place, date and a source link if you have one.</p>
      <p><strong>I’d love to meet others who want to help.</strong></p>
      <p>If you work in forestry, GIS or remote sensing, or have satellite images or forest boundaries you can share, I’d love to <a href="#contact-en">hear from you</a> and compare notes on a specific case. Developers can also contribute on <a href="https://github.com/sycu8/wildfire-map">GitHub</a>.</p>
      <p>If you’ve found the project useful, please share <a href="/">chayrung.vn</a> with someone who might need it. A small piece of information shared at the right time might just help save a forest.</p>
    </div>`;
}

export const storyStyle = `<style>
.about-page .story { max-width: 60rem; margin: 0 auto 3rem; line-height: 1.72; }
.about-page .story > p, .about-page .story > h2 { max-width: 42rem; margin-inline: auto; }
.about-page .story > h2 { margin-top: 2em; text-wrap: balance; }
.about-page .story-date { font-size: .9rem; font-weight: 600; color: #286347; }
.about-page .story a { text-underline-offset: .18em; }
.about-page .story figure { margin: 1.6rem auto; min-width: 0; }
.about-page .story figcaption { max-width: 42rem; margin: .55rem auto 0; font-size: .9rem; color: #505953; line-height: 1.55; }
.about-page .story-pair { margin: 1.75rem auto; display: grid; grid-template-columns: 1.1fr 1fr; gap: clamp(1.5rem,4vw,3rem); align-items: start; }
.about-page .story-pair figure, .about-page .story-pair p:first-child { margin-top: 0; }
.about-page .story-image { display:block; box-sizing:border-box; width:100%; padding:0; border:0; background:transparent; font:inherit; cursor:zoom-in; text-decoration:none; }
.about-page button.story-image span { float:none; display:flex; justify-content:end; margin:.5rem 0 0; }
.about-page button.story-image + figcaption { margin-top:.15rem; }
.about-page .story-image img { display: block; width: 100%; height: auto; border-radius: .8rem; outline: 1px solid #848c833d; }
.about-page .story-image span { float: right; margin: .45rem 0 .35rem .85rem; display: inline-flex; gap: .3rem; align-items: center; color: #216247; font-size: .84rem; font-weight: 600; }
.about-page .story figure::after { content: ""; display: table; clear: both; }
.about-page .story-image:hover span { text-decoration: underline; }
.about-page .story-pair figure { margin-bottom: 0; }
.about-page .story-pair p:last-child { margin-bottom: 0; }
.about-page .story > figure.story-satellite { max-width: 46rem; }
body.seo-page .about-page .about-hero { column-gap: 1.4rem; }
html:has(.story-zoom[open]) { overflow: hidden; }
.story-zoom { border: 0; background: #12251e; color: white; padding: 0; width: 100%; max-width: none; height: 100%; height: 100dvh; max-height: none; }
.story-zoom[open] { display: flex; flex-direction: column; }
.story-zoom::backdrop { background: #12251e; }
.story-zoom .zoom-controls { display: flex; justify-content: end; gap: 12px; padding: max(.5rem,env(safe-area-inset-top)) max(1rem,env(safe-area-inset-right)) .5rem 1rem; }
.story-zoom button { background:#f3f0e8; border:0; color:#123e32; border-radius: 24px; padding: .5rem 1.1rem; font: 600 1rem/1.35 "Be Vietnam Pro",sans-serif; cursor:pointer; min-height: 44px; }
.story-zoom .zoom-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; display:flex; padding: 0 0 env(safe-area-inset-bottom); }
.story-zoom img { display:block; flex: none; max-width:100%; max-height:100%; margin:auto; object-fit:contain; cursor: zoom-in; }
.story-zoom .zoom-full img { max-width:none; max-height:none; width: max(110%,var(--read-width)); height:auto; cursor:zoom-out; }
@media (max-width: 760px) {
  body.seo-page .seo.about-page { padding: 1rem clamp(.9rem,4vw,1.5rem) 2.5rem; }
  body.seo-page .about-page .about-hero { grid-template-columns: minmax(0,1fr); padding: 1.25rem; min-height:0; margin: 1rem 0; }
  body.seo-page .about-page .about-hero h1 { font-size: clamp(1.75rem,7.2vw,2.5rem); line-height:1.18; text-wrap: balance; }
  body.seo-page .about-art { display: none; }
  .about-page .story { font-size: 1.05rem; }
  .about-page .story-pair { display:block; margin: 1.25rem auto; }
  .about-page .story figure { margin: 1.25rem auto; }
  .about-page .story-pair figure { max-width:29rem; }
  .about-page .story h2 { margin-top: 1.6em; }
  body.seo-page .about-page .about-nav { align-items:center; padding-bottom:.6rem; }
  body.seo-page .about-nav nav a { display:inline-flex; align-items:center; min-height:44px; }
}
@media (max-width: 550px) {
  body.seo-page .about-page .about-nav { position: relative; display:block; }
  body.seo-page .about-nav a.brand { min-height:44px; }
  body.seo-page .about-nav nav button { position:absolute; right:0; top:0; }
  body.seo-page .about-nav nav { justify-content:space-between; }
}
@media (prefers-color-scheme:dark) {
  .about-page .story-date, .about-page .story-image span { color: #a4d4b6; }
  .about-page .story figcaption { color: #d1d9d2; }
}
</style>`;

export const storyViewer = `
<dialog class="story-zoom">
  <div class="zoom-controls">
    <button type="button" aria-pressed="false"></button>
    <form method="dialog"><button autofocus></button></form>
  </div>
  <div class="zoom-scroll" tabindex="0"><img alt="" /></div>
</dialog>
<script>
(function(){
  const dialog = document.querySelector(".story-zoom");
  if (!dialog.showModal) return;
  const box = dialog.querySelector(".zoom-scroll");
  const photo = box.querySelector("img");
  const zoom = dialog.querySelector("[aria-pressed]");
  function resize(full, x, y) {
    const vi = document.documentElement.lang === "vi";
    box.classList.toggle("zoom-full", full);
    zoom.setAttribute("aria-pressed", String(full));
    zoom.textContent = full ? (vi ? "Thu nhỏ" : "Fit") : (vi ? "Phóng to" : "Zoom in");
    box.scrollTo(x * photo.clientWidth - box.clientWidth / 2, y * photo.clientHeight - box.clientHeight / 2);
  }
  document.querySelectorAll(".story-image").forEach(link => {
    // A plain link works without JS. With a viewer, avoid document prefetch for image URLs.
    const button = document.createElement("button");
    button.type = "button";
    button.className = link.className;
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-label", link.getAttribute("aria-label"));
    button.append(...link.childNodes);
    link.replaceWith(button);
    button.addEventListener("click", () => {
      const thumb = button.querySelector("img");
      photo.alt = thumb.alt;
      photo.style.setProperty("--read-width", Math.max(thumb.width * 1.5, Number(thumb.getAttribute("width")) / 2) + "px");
      photo.src = link.href;
      dialog.setAttribute("aria-label",photo.alt);
      dialog.querySelector("form button").textContent = document.documentElement.lang === "vi" ? "Đóng ×" : "Close ×";
      dialog.showModal();
      resize(false,0,0);
    });
  });
  zoom.onclick = () => resize(!box.classList.contains("zoom-full"), 0, 0);
  photo.onclick = event => resize(!box.classList.contains("zoom-full"), event.offsetX/photo.clientWidth, event.offsetY/photo.clientHeight);
  box.onclick = event => { if(event.target === box) dialog.close(); };
})();
</script>`;
