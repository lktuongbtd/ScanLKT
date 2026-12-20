"""Chuẩn bị mô hình đọc công thức toán (ảnh -> LaTeX) cho bản web.

Tải bản ONNX của LaTeX-OCR (pix2tex, MIT) do RapidLaTeXOCR (Apache-2.0) phát hành,
tính sẵn phần chuẩn hoá trọng số, nén int8 (từ 140 MB còn khoảng 33 MB).
Chạy:  pip install onnx onnxruntime numpy && python tools/prepare_math.py
Kết quả: .cache/math/{encoder.onnx, decoder.onnx, vocab.json}
"""
import json, os, sys, urllib.request
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import numpy_helper
from onnxruntime.quantization import QuantType, quantize_dynamic

URL = 'https://github.com/RapidAI/RapidLaTeXOCR/releases/download/v0.0.0/'
root = Path(__file__).resolve().parent.parent
raw = root / '.cache' / 'math-raw'
out = root / '.cache' / 'math'
raw.mkdir(parents=True, exist_ok=True)
out.mkdir(parents=True, exist_ok=True)

if (out / 'encoder.onnx').exists() and (out / 'decoder.onnx').exists() and (out / 'vocab.json').exists():
    print('Đã có mô hình trong', out)
    sys.exit(0)

for f in ['encoder.onnx', 'decoder.onnx', 'tokenizer.json']:
    p = raw / f
    if not p.exists():
        print('Tải', f)
        urllib.request.urlretrieve(URL + f, p)

# 1) Gấp hằng số (ReduceMean... trên trọng số) bằng ONNX Runtime
so = ort.SessionOptions()
so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
so.optimized_model_filepath = str(raw / 'encoder_folded.onnx')
ort.InferenceSession(str(raw / 'encoder.onnx'), so)

# 2) Gấp BatchNormalization dùng để chuẩn hoá trọng số (StdConv) thành trọng số Conv thường
m = onnx.load(str(raw / 'encoder_folded.onnx'))
g = m.graph
inits = {i.name: i for i in g.initializer}
arr = lambda n: numpy_helper.to_array(inits[n])
for n in list(g.node):
    if n.op_type == 'BatchNormalization' and all(i in inits for i in n.input):
        X, sc, B, mu, var = [arr(i) for i in n.input]
        eps = [a.f for a in n.attribute if a.name == 'epsilon'][0]
        sh = [1, -1] + [1] * (X.ndim - 2)
        Y = (X - mu.reshape(sh)) / np.sqrt(var.reshape(sh) + eps) * sc.reshape(sh) + B.reshape(sh)
        t = numpy_helper.from_array(Y.astype(np.float32), n.output[0])
        g.initializer.append(t); inits[n.output[0]] = t
        g.node.remove(n)
for n in list(g.node):
    if n.op_type == 'Reshape' and all(i in inits for i in n.input):
        t = numpy_helper.from_array(arr(n.input[0]).reshape(arr(n.input[1])), n.output[0])
        g.initializer.append(t); inits[n.output[0]] = t
        g.node.remove(n)
used = {i for n in g.node for i in n.input} | {o.name for o in g.output}
keep = [i for i in g.initializer if i.name in used]
del g.initializer[:]
g.initializer.extend(keep)
onnx.save(m, str(raw / 'encoder_f2.onnx'))

# 3) Nén int8
quantize_dynamic(str(raw / 'encoder_f2.onnx'), str(out / 'encoder.onnx'), weight_type=QuantType.QUInt8,
                 op_types_to_quantize=['MatMul', 'Gemm', 'Conv'])
quantize_dynamic(str(raw / 'decoder.onnx'), str(out / 'decoder.onnx'), weight_type=QuantType.QUInt8,
                 op_types_to_quantize=['MatMul', 'Gemm'])

# 4) Bảng từ vựng: id -> chuỗi
vocab = json.load(open(raw / 'tokenizer.json', encoding='utf-8'))['model']['vocab']
arr_v = [''] * (max(vocab.values()) + 1)
for k, v in vocab.items():
    arr_v[v] = k
json.dump(arr_v, open(out / 'vocab.json', 'w', encoding='utf-8'), ensure_ascii=False)
for f in ['encoder.onnx', 'decoder.onnx', 'vocab.json']:
    print(f, round(os.path.getsize(out / f) / 1e6, 1), 'MB')
