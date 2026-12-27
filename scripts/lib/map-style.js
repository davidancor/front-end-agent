// The stylesheet of the approved journey page. Dark, 16 px text, a border on every table cell, no lazy images.
module.exports = `
body{background:#14161c;color:#e8e8e8;font:16px/1.5 -apple-system,Inter,sans-serif;margin:0;padding:28px 36px;max-width:1500px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:22px;margin:44px 0 6px;border-top:1px solid #333a47;padding-top:22px}h3{font-size:17px;margin:26px 0 8px}h4{font-size:15px;margin:16px 0 4px}
.sub{color:#a3a9b5;font-size:14px}.lead{font-size:19px;margin:14px 0 0;max-width:60ch}
.cust{display:grid;grid-template-columns:1fr 1fr;gap:18px;border:1px solid #333a47;padding:16px 18px;margin-top:14px}
.cust ul{margin:6px 0 0;padding-left:18px}.cust li{margin:2px 0}.cust pre{grid-column:1 / -1;white-space:pre-wrap;margin:0;font:inherit}
.strip{display:flex;gap:0;align-items:stretch;margin-top:14px;overflow-x:auto}
.stage{box-sizing:border-box;flex:1 1 0;min-width:170px;border:1px solid #333a47;padding:12px 12px 10px;background:#191c23}
.arrow{box-sizing:border-box;flex:0 0 96px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;color:#a3a9b5;font-size:12.5px;padding:0 6px}
.arrow b{font-size:19px;color:#e8e8e8;display:block}.arrow .ar{font-size:26px;line-height:1;color:#6b7383}
.n{font-size:30px;font-weight:650;line-height:1.1}.n small{font-size:15px;font-weight:400;color:#a3a9b5}
.bar{height:8px;background:#2a2f3a;margin:8px 0 10px}.bar i{display:block;height:8px;background:#7fb3ff}
.k{color:#a3a9b5;font-size:13px;text-transform:uppercase;letter-spacing:.04em;margin-top:10px}
.stage ul{margin:4px 0 0;padding-left:18px;font-size:14.5px}.bad{color:#ffb4a8}.good{color:#9be3b0}.muted{color:#a3a9b5}
.film{display:flex;gap:14px;overflow-x:auto;padding-bottom:8px;margin-top:8px}
.shot{flex:0 0 250px}.shot img{width:250px;display:block;border:1px solid #333a47}.shot p{font-size:14px;margin:6px 0 0}
.shot b{display:inline-block;width:22px;height:22px;line-height:22px;text-align:center;background:#2a2f3a;margin-right:6px;font-size:13px}
.wide{flex-basis:420px}.wide img{width:420px}
table{border-collapse:collapse;margin-top:8px;font-size:15px}td,th{border:1px solid #333a47;padding:6px 10px;text-align:left;vertical-align:top}th{background:#1f232c}
td ul{margin:0;padding-left:18px}
a{color:#7fb3ff}a:visited{color:#c4adff}
details{margin-top:10px}summary{cursor:pointer;color:#7fb3ff}
.walk{margin-top:18px;border:1px solid #333a47;padding:14px 16px}
.cov{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 4px}
.cov-item{border:1px solid #333a47;background:#191c23;padding:6px 10px;font-size:14.5px}
.cov-good{border-color:#3a6b4c;color:#9be3b0}
.cov-warn{border-color:#8a4b43;background:#271a1c;color:#ffb4a8}
`;
