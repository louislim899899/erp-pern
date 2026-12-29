import http from 'node:http';
http.createServer((req,res)=>{
  if(req.method!=='POST'||req.headers['x-powerlight-token']!=='test-token'){res.writeHead(401).end();return;}
  req.resume();req.on('end',()=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({invoice_number:'SCAN-001',invoice_date:'2026-12-17',supplier:{name:'Fixture Supplier',registration_number:'REG-1'},items:[{description:'Fixture cable',quantity:2,unit_price:12.5,amount:25}],subtotal:25,tax:0,total:25,needs_review:false}));});
}).listen(Number(process.env.INVOICE_STUB_PORT),'127.0.0.1');
