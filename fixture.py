import zipfile,sys
with zipfile.ZipFile(sys.stdout.buffer,'w',zipfile.ZIP_DEFLATED) as z:
 z.writestr('orders.csv','注文番号,注文日,数量,商品名,合計金額,通貨\nA,2022年1月2日,2,"茶,緑",300,JPY\nB,2025-12-31T18:00:00Z,1,本,1500,JPY')
 z.writestr('refunds.json','[{"Order ID":"B","Refund Date":"2026-01-05","Refund Amount":300,"Refund Status":"completed"},{"Order ID":"B","Refund Date":"2026-01-06","Refund Amount":100,"Refund Status":"pending"}]')
