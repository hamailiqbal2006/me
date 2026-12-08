"""ME local ASR experiment. Random initialization; no downloaded model weights."""
import argparse, json, random, unicodedata, wave, hashlib
from pathlib import Path
import torch
from torch import nn
from torch.nn.utils.rnn import pad_sequence, pack_padded_sequence, pad_packed_sequence


def normalize(text):
    return ' '.join(unicodedata.normalize('NFC', text).casefold().split())


def read_manifest(path):
    path = Path(path).resolve()
    rows = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]
    seen, speakers = set(), {}
    for row in rows:
        if any(not isinstance(row.get(k), str) or not row[k].strip() for k in ('audio','text','speaker','dataset','license','split')):
            raise ValueError('Each row requires audio, text, speaker, dataset, license, split')
        if row['split'] not in ('train','validation','test'):
            raise ValueError('Invalid split')
        if not normalize(row['text']):
            raise ValueError('Empty target')
        audio = (path.parent / row['audio']).resolve()
        digest = hashlib.sha256(audio.read_bytes()).hexdigest()
        if digest in seen:
            raise ValueError('Duplicate audio')
        seen.add(digest)
        speaker = (row['dataset'], row['speaker'])
        if speakers.setdefault(speaker, row['split']) != row['split']:
            raise ValueError('Speaker leakage')
        row['audio'] = str(audio)
    if not all(any(r['split']==s for r in rows) for s in ('train','validation','test')):
        raise ValueError('All three splits required')
    return rows


def features(path):
    with wave.open(path, 'rb') as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (16000,1,2):
            raise ValueError('Expected 16 kHz mono PCM16 WAV')
        n=wav.getnframes()
        if n < 400 or n > 16000*30:
            raise ValueError('Expected audio duration between 25ms and 30s')
        x=torch.frombuffer(bytearray(wav.readframes(n)), dtype=torch.int16).float()/32768
    spec=torch.stft(x, n_fft=400, hop_length=160, window=torch.hann_window(400), return_complex=True, center=False).abs().log1p().T
    return (spec-spec.mean())/spec.std().clamp_min(1e-5)


class ScratchASR(nn.Module):
    def __init__(self, vocab_size, hidden=96):
        super().__init__()
        self.input=nn.Linear(201,hidden)
        self.encoder=nn.GRU(hidden,hidden,num_layers=2,batch_first=True,bidirectional=True)
        self.output=nn.Linear(hidden*2,vocab_size)

    def forward(self, x, lengths):
        packed=pack_padded_sequence(self.input(x).relu(),lengths.cpu(),batch_first=True,enforce_sorted=False)
        y,_=self.encoder(packed)
        y,_=pad_packed_sequence(y,batch_first=True)
        return self.output(y).log_softmax(-1).transpose(0,1)


def batch(rows, tokens):
    xs=[features(r['audio']) for r in rows]
    ys=[torch.tensor([tokens.get(c,1) for c in normalize(r['text'])],dtype=torch.long) for r in rows]
    lengths=torch.tensor([len(x) for x in xs]); target_lengths=torch.tensor([len(y) for y in ys])
    for x,y in zip(xs,ys):
        if len(x) < len(y)+int((y[1:]==y[:-1]).sum()):
            raise ValueError('CTC target cannot fit available frames')
    return pad_sequence(xs,batch_first=True),torch.cat(ys),lengths,target_lengths


def decode(ids, chars):
    result=[]; previous=-1
    for idx in ids:
        if idx!=previous and idx!=0: result.append(chars[idx] if idx!=1 else '�')
        previous=idx
    return ''.join(result)


def distance(a,b):
    row=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        nxt=[i]
        for j,y in enumerate(b,1): nxt.append(min(row[j]+1,nxt[-1]+1,row[j-1]+(x!=y)))
        row=nxt
    return row[-1]


@torch.no_grad()
def evaluate(model, rows, chars, tokens, device):
    model.eval(); edits=words=char_edits=char_count=0
    for r in rows:
        x,_,lengths,_=batch([r],tokens)
        pred=decode(model(x.to(device),lengths).argmax(-1)[:lengths[0],0].cpu().tolist(),chars)
        target=normalize(r['text']); edits+=distance(target.split(),pred.split()); words+=len(target.split())
        char_edits+=distance(target,pred); char_count+=len(target)
    return {'wer':edits/max(words,1),'cer':char_edits/max(char_count,1),'utterances':len(rows)}


def main():
    p=argparse.ArgumentParser();p.add_argument('manifest');p.add_argument('output');p.add_argument('--epochs',type=int,default=5);p.add_argument('--batch-size',type=int,default=8);p.add_argument('--device',default='cpu');p.add_argument('--seed',type=int,default=42);a=p.parse_args()
    if min(a.epochs,a.batch_size)<1: raise ValueError('Positive epochs and batch size required')
    random.seed(a.seed);torch.manual_seed(a.seed);torch.set_num_threads(min(4,torch.get_num_threads()))
    rows=read_manifest(a.manifest); train=[r for r in rows if r['split']=='train']; valid=[r for r in rows if r['split']=='validation'];test=[r for r in rows if r['split']=='test']
    chars=['<blank>','<unk>']+sorted(set(''.join(normalize(r['text']) for r in train)));tokens={c:i for i,c in enumerate(chars)}
    model=ScratchASR(len(chars)).to(a.device);optimizer=torch.optim.AdamW(model.parameters(),lr=0.001);criterion=nn.CTCLoss();best=float('inf');history=[]
    output=Path(a.output);output.mkdir(parents=True,exist_ok=False)
    for epoch in range(a.epochs):
        model.train();random.shuffle(train);losses=[]
        for i in range(0,len(train),a.batch_size):
            x,y,l,t=batch(train[i:i+a.batch_size],tokens);optimizer.zero_grad();loss=criterion(model(x.to(a.device),l),y.to(a.device),l,t)
            if not torch.isfinite(loss):raise ValueError('Non-finite CTC loss')
            loss.backward();nn.utils.clip_grad_norm_(model.parameters(),5);optimizer.step();losses.append(loss.item())
        metrics=evaluate(model,valid,chars,tokens,a.device);record={'epoch':epoch+1,'train_loss':sum(losses)/len(losses),'validation':metrics};history.append(record);print(json.dumps(record),flush=True)
        if metrics['wer']<best:
            best=metrics['wer'];torch.save({'state_dict':model.state_dict(),'chars':chars,'architecture':'gru-ctc-v1'},output/'best.pt')
    model.load_state_dict(torch.load(output/'best.pt',map_location=a.device,weights_only=True)['state_dict']);result={'train_count':len(train),'validation_count':len(valid),'test_count':len(test),'parameters':sum(p.numel() for p in model.parameters()),'history':history,'test':evaluate(model,test,chars,tokens,a.device),'manifest_sha256':hashlib.sha256(Path(a.manifest).read_bytes()).hexdigest(),'seed':a.seed,'pretrained_weights':False};(output/'metrics.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))

if __name__=='__main__': main()
