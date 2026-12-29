import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';

export type LegacyRow = Record<string, string | null>;
type Table = { columns: string[]; rows: LegacyRow[] };
export type MysqlDump = Map<string, Table>;

export async function readDump(path: string, limit=200*1024*1024) {
  const file=createReadStream(path);
  const stream=path.toLowerCase().endsWith('.gz')?file.pipe(createGunzip()):file;
  const parts:Buffer[]=[];
  let count=0;
  try {
    for await(const chunk of stream as AsyncIterable<Buffer>){
      count+=chunk.length;
      if(count>limit)throw new Error('The decompressed export exceeds 200 MiB. Export the ERP tables only or run a reviewed batched migration.');
      parts.push(chunk);
    }
  } finally {stream.destroy();file.destroy();}
  return Buffer.concat(parts).toString('utf8').replace(/^\uFEFF/,'');
}

function* statements(sql:string):Generator<string> {
  let start=0;
  let quote='';
  for(let i=0;i<sql.length;i++){
    const char=sql[i];
    if(quote){
      if(char==='\\'&&quote!=='`'){i++;continue;}
      if(char===quote){
        if(sql[i+1]===quote)i++;
        else quote='';
      }
      continue;
    }
    if(char==="'"||char==='"'||char==='`'){quote=char;continue;}
    if(char==='/'&&sql[i+1]==='*'){
      const end=sql.indexOf('*/',i+2);
      if(end<0)throw new Error('The export contains an incomplete SQL comment.');
      if(!sql.slice(start,i).trim())start=end+2;
      i=end+1;continue;
    }
    if(char==='#'||(char==='-'&&sql[i+1]==='-'&&/\s/.test(sql[i+2]||' '))){
      const end=sql.indexOf('\n',i+1);
      if(end<0){if(!sql.slice(start,i).trim())start=sql.length;break;}
      if(!sql.slice(start,i).trim())start=end+1;
      i=end;continue;
    }
    if(char===';'){
      yield sql.slice(start,i).trim();
      start=i+1;
    }
  }
  if(quote)throw new Error('The export ends inside a quoted value. Export the database again.');
  const tail=sql.slice(start).trim();
  if(tail&&!/^(--|#)/.test(tail))yield tail;
}

const ident='(?:`([A-Za-z0-9_$]+)`|([A-Za-z0-9_$]+))';
const qualified='(?:'+ident+'\\s*\\.\\s*)?'+ident;
const splitName=(a?:string,b?:string)=>(a??b??'').toLowerCase();
const createPattern=new RegExp('^CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?'+qualified+'\\s*\\(','i');
const insertPattern=new RegExp('^(?:INSERT(?:\\s+IGNORE)?|REPLACE)\\s+INTO\\s+'+qualified+'\\s*(?:\\(([^()]*)\\)\\s*)?VALUES?\\s*','i');
const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const mysqlEscapes:Record<string,string>={'0':'\0','n':'\n','r':'\r','t':'\t','b':'\b','Z':'\x1a'};

function* readValues(data:string, columns:string[], table:string):Generator<LegacyRow> {
  let cursor=0;
  const skip=()=>{while(cursor<data.length&&/\s/.test(data[cursor]))cursor++;};
  while(cursor<data.length){
    skip();
    if(data[cursor++]!=='(')throw new Error('Unsupported INSERT tuple for '+table+'.');
    const values:(string|null)[]=[];
    for(;;){
      skip();
      const char=data[cursor];
      if(char==="'"||char==='"'){
        cursor++;
        let value='',closed=false;
        while(cursor<data.length){
          const point=data[cursor++];
          if(point==='\\'){
            const escaped=data[cursor++];
            if(escaped===undefined)break;
            value+=mysqlEscapes[escaped]??escaped;
          }else if(point===char){
            if(data[cursor]===char){value+=char;cursor++;}
            else{closed=true;break;}
          }else value+=point;
        }
        if(!closed)throw new Error('Incomplete INSERT value for '+table+'.');
        values.push(value);
      } else {
        const begin=cursor;
        while(cursor<data.length&&data[cursor]!==','&&data[cursor]!==')')cursor++;
        const token=data.slice(begin,cursor).trim();
        if(/^NULL$/i.test(token))values.push(null);
        else if(decimal.test(token))values.push(token);
        else if(/^(TRUE|FALSE)$/i.test(token))values.push(/^TRUE$/i.test(token)?'1':'0');
        else if(/^(?:0x[\da-f]+|X'[\da-f]*'|b'[01]+')$/i.test(token))values.push(token);
        else throw new Error('Unsupported SQL value for '+table+'. Export plain INSERT statements.');
      }
      skip();
      const delim=data[cursor++];
      if(delim===')')break;
      if(delim!==',')throw new Error('Incomplete INSERT row for '+table+'.');
    }
    if(values.length!==columns.length)throw new Error('Column count mismatch for '+table+'. Export structure and data with complete inserts.');
    yield Object.fromEntries(columns.map((column,i)=>[column,values[i]]));
    skip();
    if(cursor===data.length)return;
    if(data[cursor++]!==',')throw new Error('Unsupported INSERT suffix for '+table+'.');
  }
}

export function parseDump(sql:string):MysqlDump {
  const tables:MysqlDump=new Map();
  for(const statement of statements(sql)){
    const create=createPattern.exec(statement);
    if(create){
      const name=splitName(create[3],create[4]);
      const body=statement.slice(create[0].length);
      const rawColumns=Array.from(body.matchAll(/(?:^|\n)\s*`([^\r\n`]+)`\s+\w+/g),match=>match[1].toLowerCase());
      if(rawColumns.length)tables.set(name,{columns:rawColumns,rows:tables.get(name)?.rows??[]});
      continue;
    }
    if(!/^(?:INSERT|REPLACE)\b/i.test(statement))continue;
    const insert=insertPattern.exec(statement);
    if(!insert)throw new Error('Unsupported SQL INSERT statement. Export using phpMyAdmin SQL with INSERT and complete inserts.');
    const name=splitName(insert[3],insert[4]);
    const table=tables.get(name)??{columns:[],rows:[]};
    const columns=insert[5]?.split(',').map(x=>x.trim().replace(/^`|`$/g,'').toLowerCase())??table.columns;
    if(!columns.length)throw new Error('Missing column names for '+name+'. Enable complete inserts or include table structures.');
    if(!table.columns.length)table.columns=[...columns];
    for(const row of readValues(statement.slice(insert[0].length),columns,name))table.rows.push(row);
    tables.set(name,table);
  }
  return tables;
}

const anchors=['project','company','job','job_transaction','invoice','quotation','purchase_order','item'];
export function detectPrefix(tables:MysqlDump, requested?:string) {
  if(requested!==undefined){
    if(!/^[\w]*$/.test(requested)||!anchors.some(table=>tables.has(requested.toLowerCase()+table)))throw new Error('No ERP tables use the specified prefix.');
    return requested.toLowerCase();
  }
  const candidates=new Map<string,number>();
  for(const key of tables.keys()){
    const match=anchors.find(anchor=>key===anchor||key.endsWith('_'+anchor));
    if(!match)continue;
    const prefix=key.slice(0,-match.length);
    candidates.set(prefix,(candidates.get(prefix)??0)+1);
  }
  const ranked=[...candidates].sort((a,b)=>b[1]-a[1]);
  if(!ranked.length)throw new Error('No mapped Yii2 ERP tables were found in this export.');
  if(ranked[1]?.[1]===ranked[0][1])throw new Error('Multiple ERP table prefixes are present. Pass --prefix explicitly.');
  return ranked[0][0];
}
