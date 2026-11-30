# %%
import math
import os

from trame.app import get_server
from trame.ui.vuetify import SinglePageWithDrawerLayout
from trame.widgets import vtk, vuetify, trame

from vtkmodules.vtkCommonCore import (
    vtkDoubleArray,
    vtkLookupTable,
    vtkPoints,
    vtkStringArray,
)
from vtkmodules.vtkCommonDataModel import (
    vtkCellArray,
    vtkDataObject,
    vtkPlane,
    vtkPolyData,
)
from vtkmodules.vtkFiltersCore import (
    vtkCellDataToPointData,
    vtkContourFilter,
    vtkCutter,
)
from vtkmodules.vtkRenderingAnnotation import (
    vtkCubeAxesActor,
    vtkAxesActor,
    vtkScalarBarActor,
)
from vtkmodules.vtkRenderingCore import (
    vtkActor,
    vtkDataSetMapper,
    vtkPolyDataMapper,
    vtkRenderer,
    vtkRenderWindow,
)
from vtkmodules.vtkCommonTransforms import vtkTransform
from vtkmodules.vtkFiltersGeneral import vtkTransformFilter
from vtkmodules.util.numpy_support import vtk_to_numpy
from vtkmodules.vtkIOLegacy import vtkDataSetReader
from vtkmodules.vtkIOXML import vtkXMLGenericDataObjectReader
from trame_vtk.modules.vtk.serializers import configure_serializer


from vtkmodules.vtkCommonColor import vtkNamedColors

CURRENT_DIRECTORY = os.path.abspath(os.path.dirname(__file__))
DATA_DIRECTORY = os.path.join(CURRENT_DIRECTORY, "data")
MODEL_EXTENSIONS = (".vtk", ".vtu", ".vtr", ".vts")

# -----------------------------------------------------------------------------
# Constants
# -----------------------------------------------------------------------------
colors = vtkNamedColors()


class Representation:
    Points = 0
    Wireframe = 1
    Surface = 2
    SurfaceWithEdges = 3


class LookupTable:
    Rainbow = 0
    InvertedRainbow = 1
    SaturatedRainbow = 2
    Turbo = 3
    CoolToWarm = 4
    Greyscale = 5


# Turbo colormap (Google/Mikhail Potapov) — (t, R, G, B)
_TURBO = [
    (0.00, 0.18995, 0.07176, 0.23217),
    (0.10, 0.25107, 0.25237, 0.63374),
    (0.20, 0.14660, 0.40550, 0.89453),
    (0.30, 0.02660, 0.57862, 0.83278),
    (0.40, 0.13397, 0.71115, 0.61184),
    (0.50, 0.46004, 0.78846, 0.35936),
    (0.60, 0.77655, 0.80556, 0.12184),
    (0.70, 0.96852, 0.70929, 0.14274),
    (0.80, 0.98700, 0.50130, 0.01370),
    (0.90, 0.90900, 0.26990, 0.01369),
    (1.00, 0.50000, 0.01960, 0.01960),
]

# Cool-to-Warm diverging (ParaView default)
_COOL_WARM = [
    (0.0, 0.231, 0.298, 0.752),
    (0.5, 0.865, 0.865, 0.865),
    (1.0, 0.706, 0.016, 0.149),
]


# -----------------------------------------------------------------------------
# VTK pipeline
# -----------------------------------------------------------------------------
renderer = vtkRenderer()
renderWindow = vtkRenderWindow()
renderWindow.AddRenderer(renderer)

# -----------------------------------------------------------------------------
# Models - every VTK file in the data folder
# -----------------------------------------------------------------------------
model_files = sorted(
    f for f in os.listdir(DATA_DIRECTORY) if f.lower().endswith(MODEL_EXTENSIONS)
) if os.path.isdir(DATA_DIRECTORY) else []
if not model_files:
    raise FileNotFoundError(
        f"No model files ({', '.join(MODEL_EXTENSIONS)}) found in: {DATA_DIRECTORY}"
    )


def _read_with_meshio(path):
    # Fallback for XML files the VTK reader fails to parse: convert to legacy VTK
    import tempfile

    import meshio

    with tempfile.TemporaryDirectory() as tmp:
        tmp_path = os.path.join(tmp, "model.vtk")
        meshio.write(tmp_path, meshio.read(path), binary=True)
        reader = vtkDataSetReader()
        reader.SetFileName(tmp_path)
        reader.Update()
        output = reader.GetOutput()
        data = output.NewInstance()
        data.ShallowCopy(output)
    return data


def read_model(filename):
    path = os.path.join(DATA_DIRECTORY, filename)
    if filename.lower().endswith(".vtk"):
        reader = vtkDataSetReader()
    else:
        reader = vtkXMLGenericDataObjectReader()
    reader.SetFileName(path)
    reader.Update()
    data = reader.GetOutput()

    if data is None or data.GetNumberOfPoints() == 0:
        print(f"VTK reader failed for {filename}, retrying with meshio")
        data = _read_with_meshio(path)
    return _make_z_down(data, filename)


def _make_z_down(data, filename):
    """Flip Z of models stored as elevation (mostly negative Z) so depth is positive down."""
    _, _, _, _, zmin, zmax = data.GetBounds()
    if abs(zmin) <= abs(zmax):
        return data

    print(f"Flipping Z of {filename} to positive down (was {zmin:g} to {zmax:g})")
    if data.IsA("vtkPointSet"):
        points = vtk_to_numpy(data.GetPoints().GetData())
        points[:, 2] *= -1.0
        data.GetPoints().Modified()
        data.Modified()
        return data

    # Grids without explicit points (rectilinear, image) become structured grids
    transform = vtkTransform()
    transform.Scale(1.0, 1.0, -1.0)
    transform_filter = vtkTransformFilter()
    transform_filter.SetTransform(transform)
    transform_filter.SetInputData(data)
    transform_filter.Update()
    return transform_filter.GetOutput()


def extract_arrays(data):
    dataset_arrays = []
    fields = [
        (data.GetPointData(), vtkDataObject.FIELD_ASSOCIATION_POINTS),
        (data.GetCellData(), vtkDataObject.FIELD_ASSOCIATION_CELLS),
    ]
    for field_arrays, association in fields:
        for i in range(field_arrays.GetNumberOfArrays()):
            array = field_arrays.GetArray(i)
            if array is None or array.GetName() is None:
                continue
            array_range = array.GetRange()
            dataset_arrays.append(
                {
                    "text": array.GetName(),
                    "value": len(dataset_arrays),
                    "range": list(array_range),
                    "type": association,
                }
            )

    if not dataset_arrays:
        # If the dataset has no arrays, create a dummy entry so UI won't crash.
        dataset_arrays = [
            {
                "text": "(none)",
                "value": 0,
                "range": [0.0, 1.0],
                "type": vtkDataObject.FIELD_ASSOCIATION_CELLS,
            }
        ]
    return dataset_arrays


# -----------------------------------------------------------------------------
# Color maps
# -----------------------------------------------------------------------------
def _interp_rgb(control_points, t):
    if t <= control_points[0][0]:
        return control_points[0][1:]
    if t >= control_points[-1][0]:
        return control_points[-1][1:]
    for i in range(len(control_points) - 1):
        t0, r0, g0, b0 = control_points[i]
        t1, r1, g1, b1 = control_points[i + 1]
        if t0 <= t <= t1:
            f = (t - t0) / (t1 - t0)
            return r0 + f * (r1 - r0), g0 + f * (g1 - g0), b0 + f * (b1 - b0)
    return control_points[-1][1:]


def _make_lut(preset, vmin, vmax, log_scale=False):
    _v_min = vmin
    if log_scale:
        _v_min = max(_v_min, 1e-300)
    _v_max = vmax

    _N = 256
    lut = vtkLookupTable()
    lut.SetNumberOfTableValues(_N)
    lut.SetTableRange(_v_min, _v_max)

    if log_scale and _v_min > 0:
        lut.SetScaleToLog10()
    else:
        lut.SetScaleToLinear()

    if preset == LookupTable.Rainbow:
        lut.SetHueRange(0.667, 0.0)
        lut.SetSaturationRange(1.0, 1.0)
        lut.SetValueRange(1.0, 1.0)
        lut.Build()

    elif preset == LookupTable.InvertedRainbow:
        lut.SetHueRange(0.0, 0.667)
        lut.SetSaturationRange(1.0, 1.0)
        lut.SetValueRange(1.0, 1.0)
        lut.Build()

    elif preset == LookupTable.SaturatedRainbow:
        lut.SetHueRange(0.8, 0.0)
        lut.SetSaturationRange(1.0, 1.0)
        lut.SetValueRange(1.0, 1.0)
        lut.Build()

    elif preset == LookupTable.Turbo:
        lut.Build()
        for i in range(_N):
            r, g, b = _interp_rgb(_TURBO, i / (_N - 1))
            lut.SetTableValue(i, r, g, b, 1.0)

    elif preset == LookupTable.CoolToWarm:
        lut.Build()
        for i in range(_N):
            r, g, b = _interp_rgb(_COOL_WARM, i / (_N - 1))
            lut.SetTableValue(i, r, g, b, 1.0)

    elif preset == LookupTable.Greyscale:
        lut.SetHueRange(0.0, 0.0)
        lut.SetSaturationRange(0.0, 0.0)
        lut.SetValueRange(0.0, 1.0)
        lut.Build()

    return lut


def _update_scalar_bar_labels(scalar_bar, log_scale, vmin, vmax):
    if log_scale and vmin > 0 and vmax > vmin:
        scalar_bar.SetNumberOfLabels(0)
        vals = vtkDoubleArray()
        lbls = vtkStringArray()
        lo = math.floor(math.log10(vmin))
        hi = math.ceil(math.log10(vmax))
        for exp in range(int(lo), int(hi) + 1):
            for mult in (1, 2, 5):
                v = mult * (10.0 ** exp)
                if vmin <= v <= vmax:
                    fmt = f"{v:.2e}" if (v >= 10000 or v < 0.01) else f"{v:g}"
                    vals.InsertNextValue(v)
                    lbls.InsertNextValue(fmt)
        if vals.GetNumberOfTuples() == 0:
            vals.InsertNextValue(vmin)
            lbls.InsertNextValue(f"{vmin:.3g}")
            vals.InsertNextValue(vmax)
            lbls.InsertNextValue(f"{vmax:.3g}")
        try:
            scalar_bar.SetAnnotations(vals, lbls)
            scalar_bar.DrawAnnotationsOn()
        except AttributeError:
            scalar_bar.SetNumberOfLabels(8)
    else:
        try:
            scalar_bar.DrawAnnotationsOff()
        except AttributeError:
            pass
        scalar_bar.SetNumberOfLabels(8)


# -----------------------------------------------------------------------------
# Scene-wide actors: cube axes, orientation axes, sites
# -----------------------------------------------------------------------------
cube_axes = vtkCubeAxesActor()
renderer.AddActor(cube_axes)

cube_axes.SetCamera(renderer.GetActiveCamera())
cube_axes.SetXLabelFormat("%6.1f")
cube_axes.SetYLabelFormat("%6.1f")
cube_axes.SetZLabelFormat("%6.1f")
cube_axes.SetFlyModeToOuterEdges()

# Orientation axes — SetPosition/SetScale are serialized by trame; SetUserTransform is not
# Scale is set by update_scene()
axes = vtkAxesActor()
axes.SetXAxisLabelText("X")
axes.SetYAxisLabelText("Y")
axes.SetZAxisLabelText("Z")
renderer.AddActor(axes)

# Sites (surface points from sites.csv rendered as coloured points)
sites_path = os.path.join(CURRENT_DIRECTORY, "sites.csv")
sites_xy = []
sites_pts = vtkPoints()
sites_verts = vtkCellArray()
if os.path.exists(sites_path):
    with open(sites_path) as _f:
        for _line in _f:
            _parts = _line.strip().split()
            if len(_parts) >= 2:
                try:
                    # sites.csv columns are northing, easting; models use X=easting
                    sites_xy.append((float(_parts[1]), float(_parts[0])))
                except ValueError:
                    pass
# Z is set to the top of the visible models by update_scene()
for _idx, (_x, _y) in enumerate(sites_xy):
    sites_pts.InsertNextPoint(_x, _y, 0.0)
    sites_verts.InsertNextCell(1)
    sites_verts.InsertCellPoint(_idx)

sites_pd = vtkPolyData()
sites_pd.SetPoints(sites_pts)
sites_pd.SetVerts(sites_verts)

sites_mapper = vtkPolyDataMapper()
sites_mapper.SetInputData(sites_pd)
sites_actor = vtkActor()
sites_actor.SetMapper(sites_mapper)
sites_actor.GetProperty().SetColor(colors.GetColor3d("Yellow"))
sites_actor.GetProperty().SetPointSize(8)
sites_actor.GetProperty().SetRepresentationToPoints()
renderer.AddActor(sites_actor)

renderer.SetBackground(0.2, 0.4, 0.6)

# -----------------------------------------------------------------------------
# GUI and Trame setup
# -----------------------------------------------------------------------------
configure_serializer(encode_lut=True, skip_light=True)
server = get_server(client_type="vue2")
state, ctrl = server.state, server.controller
state.setdefault("active_ui", None)


# -----------------------------------------------------------------------------
# Helpers
# -----------------------------------------------------------------------------
def update_representation(actor, mode):
    prop = actor.GetProperty()
    if mode == Representation.Points:
        prop.SetRepresentationToPoints()
        prop.SetPointSize(5)
        prop.EdgeVisibilityOff()
    elif mode == Representation.Wireframe:
        prop.SetRepresentationToWireframe()
        prop.SetPointSize(1)
        prop.EdgeVisibilityOff()
    elif mode == Representation.Surface:
        prop.SetRepresentationToSurface()
        prop.SetPointSize(1)
        prop.EdgeVisibilityOff()
    elif mode == Representation.SurfaceWithEdges:
        prop.SetRepresentationToSurface()
        prop.SetPointSize(1)
        prop.EdgeVisibilityOn()


def _set_scalar_mode(mapper, array):
    mapper.SelectColorArray(array.get("text"))
    if array.get("type") == vtkDataObject.FIELD_ASSOCIATION_POINTS:
        mapper.SetScalarModeToUsePointFieldData()
    else:
        mapper.SetScalarModeToUseCellFieldData()
    mapper.SetScalarVisibility(True)


# -----------------------------------------------------------------------------
# One pipeline per model: mesh, contour and 3 slices sharing one color map
# -----------------------------------------------------------------------------
SLICE_NORMALS = {"slice_z": (0, 0, 1), "slice_x": (1, 0, 0), "slice_y": (0, 1, 0)}
PARTS = ("mesh", "contour", "slice_z", "slice_x", "slice_y")
PART_NAMES = {
    "mesh": "Mesh",
    "contour": "Contour",
    "slice_z": "Slice Z",
    "slice_x": "Slice X",
    "slice_y": "Slice Y",
}
# Initial visibility of each part (the model itself must be visible too)
PART_VISIBLE = {"mesh": 0, "contour": 1, "slice_z": 1, "slice_x": 1, "slice_y": 1}
PART_REPRESENTATION = {
    "mesh": Representation.Surface,
    "contour": Representation.Surface,
    "slice_z": Representation.SurfaceWithEdges,
    "slice_x": Representation.SurfaceWithEdges,
    "slice_y": Representation.SurfaceWithEdges,
}
PART_OPACITY = {"mesh": 1.0, "contour": 1.0, "slice_z": 0.9, "slice_x": 0.9, "slice_y": 0.9}
# Default color map by array name, so grav/mag stand apart from the MT models
ARRAY_PRESETS = {
    "density": LookupTable.CoolToWarm,
    "susceptibility": LookupTable.Turbo,
}


class ModelPipeline:
    def __init__(self, idx, filename):
        self.key = f"m{idx}"
        self.filename = filename
        self.label = os.path.splitext(filename)[0]
        self.data = None
        self.arrays = []
        self.visible = idx == 0
        self.part_visible = dict(PART_VISIBLE)
        self.lut_min = 1.0
        self.lut_max = 10000.0

    @property
    def loaded(self):
        return self.data is not None

    def name(self, suffix):
        return f"{self.key}_{suffix}"

    # State ------------------------------------------------------------------
    def init_state(self):
        # Placeholders so the UI has values before the model is loaded
        state[self.name("array_list")] = []
        state[self.name("color_array_idx")] = 0
        state[self.name("color_preset")] = LookupTable.Rainbow
        state[self.name("log_scale")] = True
        state[self.name("colormap_min")] = self.lut_min
        state[self.name("colormap_max")] = self.lut_max
        state[self.name("contour_by_array_idx")] = 0
        state[self.name("contour_value")] = 0.5
        state[self.name("contour_min")] = 0.0
        state[self.name("contour_max")] = 1.0
        state[self.name("contour_step")] = 0.01
        for part in PARTS:
            state[self.name(f"{part}_representation")] = PART_REPRESENTATION[part]
            state[self.name(f"{part}_opacity")] = PART_OPACITY[part]
        for part in SLICE_NORMALS:
            state[self.name(part)] = 0.5
            state[self.name(f"{part}_min")] = 0.0
            state[self.name(f"{part}_max")] = 1.0
            state[self.name(f"{part}_step")] = 0.01

    # Pipeline ---------------------------------------------------------------
    def load(self):
        if self.loaded:
            return
        self.data = read_model(self.filename)
        self.arrays = extract_arrays(self.data)
        self.actors = {}
        self.mappers = {}

        # Mesh
        mapper = vtkDataSetMapper()
        mapper.SetInputData(self.data)
        self._add_part("mesh", mapper)

        # Contour on point data: vtkContourFilter misreads cell scalars on structured grids
        self.contour_point_data = vtkCellDataToPointData()
        self.contour_point_data.PassCellDataOn()
        self.contour_point_data.SetInputData(self.data)
        self.contour = vtkContourFilter()
        self.contour.SetInputConnection(self.contour_point_data.GetOutputPort())
        mapper = vtkDataSetMapper()
        mapper.SetInputConnection(self.contour.GetOutputPort())
        self._add_part("contour", mapper)

        # Slices, centered, with slider ranges matching the model bounds
        xmin, xmax, ymin, ymax, zmin, zmax = self.data.GetBounds()
        self.planes = {}
        for part, (lo, hi) in (
            ("slice_z", (zmin, zmax)),
            ("slice_x", (xmin, xmax)),
            ("slice_y", (ymin, ymax)),
        ):
            plane = vtkPlane()
            plane.SetNormal(*SLICE_NORMALS[part])
            cutter = vtkCutter()
            cutter.SetCutFunction(plane)
            cutter.SetInputData(self.data)
            mapper = vtkDataSetMapper()
            mapper.SetInputConnection(cutter.GetOutputPort())
            self._add_part(part, mapper)
            self.planes[part] = plane

            mid = 0.5 * (lo + hi)
            self.set_slice(part, mid)
            state[self.name(f"{part}_min")] = lo
            state[self.name(f"{part}_max")] = hi
            state[self.name(f"{part}_step")] = (hi - lo) / 200.0 if hi > lo else 1.0
            state[self.name(part)] = mid

        self.scalar_bar = vtkScalarBarActor()
        self.scalar_bar.UnconstrainedFontSizeOff()
        self.scalar_bar.SetNumberOfLabels(8)
        self.scalar_bar.SetVerticalTitleSeparation(10)
        self.scalar_bar.SetBarRatio(self.scalar_bar.GetBarRatio() * 0.5)
        renderer.AddActor(self.scalar_bar)

        # Arrays: color and contour by the first array of the model
        default_array = self.arrays[0]
        print(
            f"Loaded {self.filename}: coloring by {default_array.get('text')} "
            f"with range {default_array.get('range')}"
        )
        state[self.name("array_list")] = self.arrays
        state[self.name("color_array_idx")] = 0
        state[self.name("contour_by_array_idx")] = 0
        state[self.name("log_scale")] = default_array.get("range")[0] > 0
        state[self.name("color_preset")] = ARRAY_PRESETS.get(
            default_array.get("text").lower(), LookupTable.Rainbow
        )
        self.color_by(default_array)
        self.contour_by(default_array)
        self.update_visibility()

    def _add_part(self, part, mapper):
        mapper.SetUseLookupTableScalarRange(True)
        actor = vtkActor()
        actor.SetMapper(mapper)
        update_representation(actor, state[self.name(f"{part}_representation")])
        actor.GetProperty().SetOpacity(state[self.name(f"{part}_opacity")])
        renderer.AddActor(actor)
        self.actors[part] = actor
        self.mappers[part] = mapper

    def update_visibility(self):
        if not self.loaded:
            return
        for part, actor in self.actors.items():
            actor.SetVisibility(bool(self.visible and self.part_visible[part]))
        self.scalar_bar.SetVisibility(self.visible)

    # Color ------------------------------------------------------------------
    def rebuild_lut(self):
        _log = state[self.name("log_scale")]
        lut = _make_lut(
            state[self.name("color_preset")], self.lut_min, self.lut_max, _log
        )
        for mapper in self.mappers.values():
            mapper.SetLookupTable(lut)
            mapper.SetUseLookupTableScalarRange(True)
        self.scalar_bar.SetLookupTable(lut)
        _update_scalar_bar_labels(self.scalar_bar, _log, self.lut_min, self.lut_max)

    def color_by(self, array):
        _log = state[self.name("log_scale")]
        self.lut_min, self.lut_max = array.get("range")
        if _log and self.lut_min <= 0:
            self.lut_min = 1e-6
        for mapper in self.mappers.values():
            _set_scalar_mode(mapper, array)
        self.scalar_bar.SetTitle(f"{array.get('text')} ({self.label[:20]})")
        state[self.name("colormap_min")] = self.lut_min
        state[self.name("colormap_max")] = self.lut_max
        self.rebuild_lut()

    def set_color_range(self, vmin, vmax):
        if state[self.name("log_scale")] and vmin <= 0:
            vmin = 1e-6
        if vmax <= vmin:
            return
        self.lut_min, self.lut_max = vmin, vmax
        self.rebuild_lut()

    # Contour / slices -------------------------------------------------------
    def contour_by(self, array):
        contour_min, contour_max = array.get("range")
        contour_value = 0.5 * (contour_max + contour_min)
        # Cell arrays are interpolated to points by contour_point_data
        self.contour.SetInputArrayToProcess(
            0, 0, 0, vtkDataObject.FIELD_ASSOCIATION_POINTS, array.get("text")
        )
        self.contour.SetValue(0, float(contour_value))

        state[self.name("contour_min")] = contour_min
        state[self.name("contour_max")] = contour_max
        state[self.name("contour_value")] = contour_value
        state[self.name("contour_step")] = max(1e-9, 0.01 * (contour_max - contour_min))

    def set_slice(self, part, value):
        origin = [0.0, 0.0, 0.0]
        origin[SLICE_NORMALS[part].index(1)] = float(value)
        self.planes[part].SetOrigin(*origin)

    # Callbacks --------------------------------------------------------------
    def register_callbacks(self):
        def on(suffix, fn):
            key = self.name(suffix)

            @state.change(key)
            def _callback(**kwargs):
                if self.loaded:
                    fn(kwargs[key])
                    ctrl.view_update()

        on("color_array_idx", lambda idx: self.color_by(self.arrays[idx]))
        on("color_preset", lambda _: self.rebuild_lut())
        on("log_scale", lambda _: self.rebuild_lut())
        on("contour_by_array_idx", lambda idx: self.contour_by(self.arrays[idx]))
        on("contour_value", lambda value: self.contour.SetValue(0, float(value)))

        @state.change(self.name("colormap_min"), self.name("colormap_max"))
        def _colormap_range(**kwargs):
            if not self.loaded:
                return
            try:
                vmin = float(kwargs[self.name("colormap_min")])
                vmax = float(kwargs[self.name("colormap_max")])
            except (ValueError, TypeError):
                return
            self.set_color_range(vmin, vmax)
            ctrl.view_update()

        for part in PARTS:
            on(
                f"{part}_representation",
                lambda mode, part=part: update_representation(self.actors[part], mode),
            )
            on(
                f"{part}_opacity",
                lambda value, part=part: self.actors[part]
                .GetProperty()
                .SetOpacity(value),
            )
        for part in SLICE_NORMALS:
            on(part, lambda value, part=part: self.set_slice(part, value))


models = [ModelPipeline(i, f) for i, f in enumerate(model_files)]
models_by_key = {m.key: m for m in models}
for _model in models:
    _model.init_state()
    _model.register_callbacks()


def update_scene():
    """Fit cube axes, orientation axes, sites and scalar bars to the visible models."""
    visible = [m for m in models if m.loaded and m.visible]
    if not visible:
        return

    all_bounds = [m.data.GetBounds() for m in visible]
    bounds = [
        min(b[0] for b in all_bounds),
        max(b[1] for b in all_bounds),
        min(b[2] for b in all_bounds),
        max(b[3] for b in all_bounds),
        min(b[4] for b in all_bounds),
        max(b[5] for b in all_bounds),
    ]
    cube_axes.SetBounds(bounds)

    R = max(bounds[1] - bounds[0], bounds[3] - bounds[2], bounds[5] - bounds[4])
    _axis_scale = R * 0.08
    axes.SetScale(_axis_scale, _axis_scale, _axis_scale)

    for _idx, (_x, _y) in enumerate(sites_xy):
        sites_pts.SetPoint(_idx, _x, _y, bounds[4])
    sites_pts.Modified()

    # Scalar bars: a single one spans the height, otherwise two per column
    # (top and bottom), with extra columns stepping in from the right edge
    for k, m in enumerate(visible):
        column, row = divmod(k, 2)
        x = 0.89 - 0.12 * column
        if len(visible) == 1:
            m.scalar_bar.SetPosition(x, 0.1)
            m.scalar_bar.SetPosition2(0.1, 0.8)
        else:
            m.scalar_bar.SetPosition(x, 0.53 if row == 0 else 0.05)
            m.scalar_bar.SetPosition2(0.1, 0.42)


def reset_camera_to(model):
    xmin, xmax, ymin, ymax, zmin, zmax = model.data.GetBounds()
    cx = 0.5 * (xmin + xmax)
    cy = 0.5 * (ymin + ymax)
    cz = 0.5 * (zmin + zmax)
    R = max(xmax - xmin, ymax - ymin, zmax - zmin)  # model size scale

    renderer.ResetCamera()
    camera = renderer.GetActiveCamera()
    camera.SetFocalPoint(cx, cy, cz)

    # Z-down convention: surface (small z) at top, depth (large z) at bottom
    camera.SetPosition(cx, cy - 2.5 * R, cz - 1.2 * R)
    camera.SetViewUp(0, 0, -1)

    renderer.ResetCameraClippingRange()


# Initial model: first file in the data folder
models[0].load()
update_scene()
reset_camera_to(models[0])


# -----------------------------------------------------------------------------
# Pipeline tree
# -----------------------------------------------------------------------------
# Models whose parts are listed in the tree; clicking a model row toggles it
expanded_models = {models[0].key}


def build_pipeline():
    pipeline = [
        {"id": "sites", "parent": "0", "visible": int(sites_actor.GetVisibility()), "name": "Sites"}
    ]
    for m in models:
        expanded = m.key in expanded_models
        pipeline.append(
            {
                "id": m.key,
                "parent": "0",
                "visible": int(m.visible),
                "name": f"{'▾' if expanded else '▸'} {m.label}",
            }
        )
        if not expanded:
            continue
        for part in PARTS:
            pipeline.append(
                {
                    "id": m.name(part),
                    "parent": m.key,
                    "visible": int(m.part_visible[part]),
                    "name": PART_NAMES[part],
                }
            )
    return pipeline


def _find_model(_id):
    """Map a tree id to (model, part); part is None for the model node itself."""
    if _id in models_by_key:
        return models_by_key[_id], None
    key, _, part = _id.partition("_")
    if key in models_by_key and part in PARTS:
        return models_by_key[key], part
    return None, None


def actives_change(ids):
    _id = ids[0]
    model, part = _find_model(_id)
    if model is not None:
        if not model.loaded:
            model.load()
            ctrl.view_update()
        if part is None:
            expanded_models.symmetric_difference_update({model.key})
            state.pipeline = build_pipeline()
            # Clear the selection so clicking the same model again toggles it back
            state.pipeline_actives = []
    state.active_ui = _id


def visibility_change(event):
    _id = event["id"]
    _visibility = bool(event["visible"])

    if _id == "sites":
        sites_actor.SetVisibility(_visibility)
    else:
        model, part = _find_model(_id)
        if model is None:
            return
        if part is None:
            model.visible = _visibility
            if _visibility:
                model.load()
        else:
            model.part_visible[part] = _visibility
        model.update_visibility()
        update_scene()

    state.pipeline = build_pipeline()
    ctrl.view_update()


# -----------------------------------------------------------------------------
# Callbacks
# -----------------------------------------------------------------------------
@state.change("cube_axes_visibility")
def update_cube_axes_visibility(cube_axes_visibility, **kwargs):
    cube_axes.SetVisibility(cube_axes_visibility)
    ctrl.view_update()


@state.change("sites_point_size")
def _sites_ps(sites_point_size, **kwargs):
    sites_actor.GetProperty().SetPointSize(sites_point_size)
    ctrl.view_update()


@state.change("sites_opacity")
def _sites_op(sites_opacity, **kwargs):
    sites_actor.GetProperty().SetOpacity(sites_opacity)
    ctrl.view_update()


# -----------------------------------------------------------------------------
# GUI elements
# -----------------------------------------------------------------------------
def standard_buttons():
    vuetify.VCheckbox(
        v_model=("cube_axes_visibility", True),
        on_icon="mdi-cube-outline",
        off_icon="mdi-cube-off-outline",
        classes="mx-1",
        hide_details=True,
        dense=True,
    )
    vuetify.VCheckbox(
        v_model="$vuetify.theme.dark",
        on_icon="mdi-lightbulb-off-outline",
        off_icon="mdi-lightbulb-outline",
        classes="mx-1",
        hide_details=True,
        dense=True,
    )
    with vuetify.VBtn(icon=True, click="$refs.view.resetCamera()"):
        vuetify.VIcon("mdi-crop-free")


def pipeline_widget():
    trame.GitTree(
        sources=("pipeline", build_pipeline()),
        actives=("pipeline_actives", []),
        actives_change=(actives_change, "[$event]"),
        visibility_change=(visibility_change, "[$event]"),
    )


def ui_card(title, ui_name):
    with vuetify.VCard(v_show=f"active_ui == '{ui_name}'"):
        vuetify.VCardTitle(
            title,
            classes="grey lighten-1 py-1 grey--text text--darken-3",
            style="user-select: none; cursor: pointer",
            hide_details=True,
            dense=True,
        )
        content = vuetify.VCardText(classes="py-2")
    return content


def common_representation_select(v_model_name):
    vuetify.VSelect(
        v_model=(v_model_name,),
        items=(
            "representations",
            [
                {"text": "Points", "value": 0},
                {"text": "Wireframe", "value": 1},
                {"text": "Surface", "value": 2},
                {"text": "SurfaceWithEdges", "value": 3},
            ],
        ),
        label="Representation",
        hide_details=True,
        dense=True,
        outlined=True,
        classes="pt-1",
    )


def opacity_slider(v_model_name):
    vuetify.VSlider(
        v_model=(v_model_name,),
        min=0,
        max=1,
        step=0.05,
        label="Opacity",
        classes="mt-1",
        hide_details=True,
        dense=True,
        thumb_label=True,
    )


def sites_card():
    with ui_card(title="Sites", ui_name="sites"):
        vuetify.VSlider(
            v_model=("sites_point_size", 8),
            min=1,
            max=20,
            step=1,
            label="Point size",
            classes="mt-1",
            hide_details=True,
            dense=True,
            thumb_label=True,
        )
        vuetify.VSlider(
            v_model=("sites_opacity", 1.0),
            min=0,
            max=1,
            step=0.05,
            label="Opacity",
            classes="mt-1",
            hide_details=True,
            dense=True,
            thumb_label=True,
        )


def model_card(m):
    with ui_card(title=m.label, ui_name=m.key):
        vuetify.VCardText(m.filename, classes="pa-0 text-caption")


def mesh_card(m):
    with ui_card(title=f"Mesh - {m.label}", ui_name=m.name("mesh")):
        common_representation_select(m.name("mesh_representation"))

        with vuetify.VRow(classes="pt-2", dense=True):
            with vuetify.VCol(cols="6"):
                vuetify.VSelect(
                    label="Color by",
                    v_model=(m.name("color_array_idx"),),
                    items=(m.name("array_list"),),
                    hide_details=True,
                    dense=True,
                    outlined=True,
                    classes="pt-1",
                )
            with vuetify.VCol(cols="6"):
                vuetify.VSelect(
                    label="Colormap",
                    v_model=(m.name("color_preset"),),
                    items=(
                        "colormaps",
                        [
                            {"text": "Rainbow",          "value": LookupTable.Rainbow},
                            {"text": "Inv Rainbow",      "value": LookupTable.InvertedRainbow},
                            {"text": "Sat Rainbow",      "value": LookupTable.SaturatedRainbow},
                            {"text": "Turbo",            "value": LookupTable.Turbo},
                            {"text": "Cool to Warm",     "value": LookupTable.CoolToWarm},
                            {"text": "Greyscale",        "value": LookupTable.Greyscale},
                        ],
                    ),
                    hide_details=True,
                    dense=True,
                    outlined=True,
                    classes="pt-1",
                )

        vuetify.VCheckbox(
            v_model=(m.name("log_scale"),),
            label="Log scale",
            dense=True,
            hide_details=True,
            classes="mt-1",
        )

        with vuetify.VRow(classes="pt-1", dense=True):
            with vuetify.VCol(cols="6"):
                vuetify.VTextField(
                    v_model=(m.name("colormap_min"),),
                    label="Color min",
                    type="number",
                    hide_details=True,
                    dense=True,
                    outlined=True,
                    classes="pt-1",
                )
            with vuetify.VCol(cols="6"):
                vuetify.VTextField(
                    v_model=(m.name("colormap_max"),),
                    label="Color max",
                    type="number",
                    hide_details=True,
                    dense=True,
                    outlined=True,
                    classes="pt-1",
                )

        opacity_slider(m.name("mesh_opacity"))


def contour_card(m):
    with ui_card(title=f"Contour - {m.label}", ui_name=m.name("contour")):
        vuetify.VSelect(
            label="Contour by",
            v_model=(m.name("contour_by_array_idx"),),
            items=(m.name("array_list"),),
            hide_details=True,
            dense=True,
            outlined=True,
            classes="pt-1",
        )

        vuetify.VSlider(
            v_model=(m.name("contour_value"),),
            min=(m.name("contour_min"),),
            max=(m.name("contour_max"),),
            step=(m.name("contour_step"),),
            label="Value",
            classes="my-1",
            thumb_label=True,
            hide_details=True,
            dense=True,
        )

        common_representation_select(m.name("contour_representation"))
        opacity_slider(m.name("contour_opacity"))


def slice_card(m, part):
    # Slider range comes from the state set by ModelPipeline.load()
    slider_model = m.name(part)
    slider_min = f"{slider_model}_min"
    slider_max = f"{slider_model}_max"
    with ui_card(title=f"{PART_NAMES[part]} - {m.label}", ui_name=slider_model):
        common_representation_select(m.name(f"{part}_representation"))

        with vuetify.VRow(dense=True, classes="pt-1"):
            with vuetify.VCol(cols="4"):
                vuetify.VBtn(
                    "Min", small=True, block=True, click=f"{slider_model}={slider_min}"
                )
            with vuetify.VCol(cols="4"):
                vuetify.VBtn(
                    "Mid",
                    small=True,
                    block=True,
                    click=f"{slider_model}=0.5*({slider_min}+{slider_max})",
                )
            with vuetify.VCol(cols="4"):
                vuetify.VBtn(
                    "Max", small=True, block=True, click=f"{slider_model}={slider_max}"
                )

        vuetify.VSlider(
            v_model=(slider_model,),
            min=(slider_min,),
            max=(slider_max,),
            step=(f"{slider_model}_step",),
            label=f"{PART_NAMES[part][-1]} position",
            classes="mt-1",
            hide_details=True,
            dense=True,
            thumb_label=True,
        )

        opacity_slider(m.name(f"{part}_opacity"))


# -----------------------------------------------------------------------------
# GUI
# -----------------------------------------------------------------------------
with SinglePageWithDrawerLayout(server) as layout:
    layout.title.set_text("Model Viewer")

    with layout.toolbar:
        vuetify.VSpacer()
        vuetify.VDivider(vertical=True, classes="mx-2")
        standard_buttons()

    with layout.drawer as drawer:
        drawer.width = 340
        pipeline_widget()
        vuetify.VDivider(classes="mb-2")
        for _model in models:
            model_card(_model)
            mesh_card(_model)
            contour_card(_model)
            for _part in SLICE_NORMALS:
                slice_card(_model, _part)
        sites_card()

    with layout.content:
        with vuetify.VContainer(fluid=True, classes="pa-0 fill-height"):
            view = vtk.VtkLocalView(renderWindow)
            ctrl.view_update = view.update
            ctrl.view_reset_camera = view.reset_camera

# -----------------------------------------------------------------------------
# Main
# -----------------------------------------------------------------------------
if __name__ == "__main__":
    server.start()
