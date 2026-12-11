$(document).ready(function () {
    // Load metadata from CSV
    loadMetadata('data/Metadata.csv');

    // Initialize metadata event listeners
    initMetadataListeners();

    // $('#myModal').modal('show')
    // $('#mailbutton').click(function (event) {
    //     window.location = "mailto:h.marzouk@uni-muenster.de";
    // });
});


var map = L.map('map', {
    zoom: 8,
    minZoom: 7,      // (optional) prevents zooming in beyond level 19
    center: L.latLng([66, 28.2]),
    attributionControl: true,
    popupMovable: true,
    closePopupOnClick: true,
    contextmenu: true,
    contextmenuItems: [{
        text: 'Close all popups',
        callback: closeAllPopups
    }, {
        text: 'Copy coordinates (lat, long)',
        callback: copyContextCoordinates
    }],
    fullscreenControl: true,
    fullscreenControlOptions: {
        position: 'topleft',
    },
});
L.control.locate().addTo(map);

map.attributionControl.setPrefix('<a href="https://leafletjs.com" title="A JavaScript library for interactive maps">Leaflet ' + L.version + '</a>');

function closeAllPopups() {
    const openPopups = [];

    map.eachLayer(function (layer) {
        if (layer instanceof L.Popup) {
            openPopups.push(layer);
            return;
        }

        const popup = layer.getPopup && layer.getPopup();
        if (popup && popup.isOpen && popup.isOpen()) {
            openPopups.push(popup);
        }
    });

    openPopups.forEach(function (popup) {
        map.closePopup(popup);
    });
}

function copyContextCoordinates(event) {
    if (!event.latlng) return;

    const coordinates = `${event.latlng.lat.toFixed(6)}, ${event.latlng.lng.toFixed(6)}`;

    copyTextToClipboard(coordinates).then(function () {
        notification.success('Copied', coordinates);
    }).catch(function () {
        notification.alert('Error', 'Could not copy coordinates');
    });
}

function copyTextToClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
        return navigator.clipboard.writeText(text);
    }

    const input = document.createElement('textarea');
    input.value = text;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    document.body.appendChild(input);
    input.select();

    try {
        document.execCommand('copy');
        return Promise.resolve();
    } catch (error) {
        return Promise.reject(error);
    } finally {
        document.body.removeChild(input);
    }
}

map.addControl(new L.Control.LinearMeasurement({
    unitSystem: 'metric',
    color: '#FF0080',
    type: 'line'
}));

// var hash = new L.Hash(map);

var notification = L.control
    .notifications({
        className: 'pastel',
        timeout: 5000,
        position: 'topleft',
        closable: true,
        dismissable: true,
    })
    .addTo(map);

L.Control.geocoder({ position: "topleft", showResultIcons: true }).addTo(map);

L.Control.betterFileLayer({
    fileSizeLimit: 60240, // File size limit in kb (10 MB)),
    text: { // If you need translate
        title: "Import a file (Max 60 MB)", // Plugin Button Text
    },
}).addTo(map);


L.control.scale(
    {
        imperial: false,
    }).addTo(map);


L.easyButton({
    states: [{
        stateName: 'openInfo',        // name the state
        icon: 'fa-question',               // and define its properties
        title: 'Information',      // like its title
        onClick: function (btn, map) {       // and its callback
            $('#myModal').modal('show')
        }
    }]
}).addTo(map)


// var browserControl = L.control.browserPrint({ position: 'topleft', title: 'Print Map' }).addTo(map);

L.geoJson(finalndBoundary, {
    // Add invert: true to invert the geometries in the GeoJSON file
    invert: true,
    renderer: L.svg({ padding: 1 }),
    color: 'gray', fillOpacity: 0.7, weight: 0
}).addTo(map);




map.on("bfl:layerloaded", function () { notification.success('Success', 'Data loaded successfully'); })
map.on("bfl:layerloaderror", function () { notification.alert('Error', 'Unable to load file'); })
map.on("bfl:filenotsupported", function () { notification.alert('Error', 'File type not supported'); })
map.on("bfl:layerisempty", function () { notification.warning('Error', 'No features in file'); })
map.on("bfl:filesizelimit", function () { notification.alert('Error', 'Maximun file size allowed is 60 MB'); })


var routingControl = null;


L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(map);

var layers = [];
for (var providerId in providers) {
    layers.push(providers[providerId]);
}

//  Add navigation
map.on('popupopen', function (e) {
    const link = e.popup._contentNode.querySelector('.navigate-link');
    if (link) {
        link.addEventListener('click', function (event) {
            event.preventDefault();

            const lat = parseFloat(this.dataset.lat);
            const lng = parseFloat(this.dataset.lng);
            const destination = L.latLng(lat, lng);

            if (routingControl !== null) {
                map.removeControl(routingControl);
            }

            navigator.geolocation.getCurrentPosition(function (pos) {
                const userLatLng = L.latLng(pos.coords.latitude, pos.coords.longitude);

                routingControl = L.Routing.control({
                    waypoints: [
                        userLatLng,
                        destination
                    ],
                    routeWhileDragging: false,
                    show: false,
                    addWaypoints: false,
                    lineOptions: {
                        styles: [
                            {
                                color: '#0077ff',      // route color
                                weight: 4,             // line thickness
                                opacity: 0.8,
                                dashArray: '8, 8'      // ✅ dashed line: 8px dash, 8px gap
                            }
                        ]
                    },
                    createMarker: () => null  // optional: no default markers
                }).addTo(map);

            }, function (err) {
                alert("Geolocation failed: " + err.message);
            });
        });
    }

    // Handle impedance curve image for all MT sites
    const impedanceContainer = e.popup._contentNode.querySelector('.impedance-container');
    if (impedanceContainer) {
        e.popup._contentNode.style.width = '250px';
        const siteName = impedanceContainer.dataset.site;
        const img = impedanceContainer.querySelector('.impedance-img');
        const msg = impedanceContainer.querySelector('.impedance-msg');
        const imagePath = `data/TFS/${siteName}.png`;

        // Create image to check if it exists
        const testImg = new Image();
        testImg.onload = function () {
            // Image exists - show it with magnifying glass button
            img.src = imagePath;
            img.style.display = 'block';
            msg.innerHTML = `<button class="btn btn-sm btn-info open-impedance-modal" data-site="${siteName}" style="margin-top: 8px; cursor: pointer;">🔍 Zoom in</button>`;

            // Add click handler for magnifying glass button
            msg.querySelector('.open-impedance-modal').addEventListener('click', function (e) {
                e.preventDefault();
                const site = this.dataset.site;
                $('#impedanceModalTitle').text(`Impedance Curve - ${site}`);
                $('#impedanceImage').attr('src', `data/TFS/${site}.png`);
                $('#impedanceModal').modal('show');
            });
        };
        testImg.onerror = function () {
            // Image not found - show message
            img.style.display = 'none';
            msg.innerHTML = `<span style="color: #dc3545;">No impedance found</span>`;
        };
        testImg.src = imagePath;
    }
});


var ctrl = L.control.iconLayers(layers).addTo(map);

let mtCTooltips = []; // Store tooltips for zoom toggle

//    // 🟩 Add permanent labels only for MT_C
//         if (layerName === 'MT_C' && feature.properties.name) {
//             layer.bindTooltip(feature.properties.name, {
//                 permanent: true,
//                 direction: 'top',
//                 className: 'mt-label'
//             });
//         }
//     }
L.easyButton({
    states: [{
        stateName: 'clearRoute',
        icon: 'fa-times-circle', // Font Awesome icon
        title: 'Clear Route',
        onClick: function (btn, map) {
            if (routingControl !== null) {
                map.removeControl(routingControl);
                routingControl = null;
            }
        }
    }]
}).addTo(map)
    ;
//  finished laodind controls

// Here start loading metadata
const apiKey = "11a96647-88c0-4011-841a-e09ff597d4f3";

const kiinteistotunnuksetLayer = L.tileLayer(
    `https://avoin-karttakuva.maanmittauslaitos.fi/avoin/wmts/1.0.0/kiinteistotunnukset/default/WGS84_Pseudo-Mercator/{z}/{y}/{x}.png?api-key=${apiKey}`,
    {
        tileSize: 256,
        minZoom: 12,
        // maxZoom: 18,
        attribution: '&copy; <a href="https://www.maanmittauslaitos.fi">Maanmittauslaitos</a>',
        opacity: 0.7
    }
);

const kiinteistojaotusLayer = L.tileLayer(
    `https://avoin-karttakuva.maanmittauslaitos.fi/avoin/wmts/1.0.0/kiinteistojaotus/default/WGS84_Pseudo-Mercator/{z}/{y}/{x}.png?api-key=${apiKey}`,
    {
        tileSize: 256,
        minZoom: 12,
        // maxZoom: 18,
        attribution: '&copy; <a href="https://www.maanmittauslaitos.fi">Maanmittauslaitos</a>',
        opacity: 0.7
    }
);


const majorLayer = L.geoJSON(major_powerline, {
    style: {
        color: 'red',
        weight: 3
    },
    onEachFeature: function (feature, layer) {
        layer.bindPopup(`Name: ${feature.properties.name}<br>Voltage: ${feature.properties.voltage} V`);
    }
})

const minorLayer = L.geoJSON(minor_powerline, {
    style: {
        color: 'blue',
        weight: 2,
        // dashArray: '5, 5'
    },
    onEachFeature: function (feature, layer) {
        layer.bindPopup(`Name: ${feature.properties.name}<br>Voltage: ${feature.properties.voltage} V`);
    }
})


// Assuming your data is in a variable named `geology`
// Step 1: Create a color palette based on unique rock names
const colorMap = {};
const colorList = [
    '#bcf60c', '#e6beff', '#ffe119', '#4363d8', '#f58231',
    '#911eb4', '#46f0f0', '#f032e6', '#e6194b', '#fabebe',
    '#008080', '#3cb44b', '#9a6324', '#fffac8', '#800000'
];
let colorIndex = 0;

map.createPane('geologyPane');
map.getPane('geologyPane').style.zIndex = 200;  // lower than default overlay zIndex
// Step 2: Create the GeoJSON layer
const geologyLayer = L.geoJSON(geology, {
    pane: 'geologyPane',  // 🔽 use your custom pane

    style: function (feature) {
        const rock = feature.properties.ROCK_NAME || "Unknown";
        if (!colorMap[rock]) {
            colorMap[rock] = colorList[colorIndex % colorList.length];
            colorIndex++;
        }
        return {
            color: colorMap[rock],
            weight: 1,
            fillOpacity: 0.5
        };
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties;
        const popupContent = `
        <table style="width:100%; font-size: 13px;">
            <tr><th>OBJECTID</th><td>${p.OBJECTID || "-"}</td></tr>
            <tr><th>Eon</th><td>${p.EON_ || "-"}</td></tr>
            <tr><th>Era</th><td>${p.ERA_ || "-"}</td></tr>
            <tr><th>Chronostrat. Unit</th><td>${p.CHRONOSTRATICRAPHIC_UNIT_ || "-"}</td></tr>
            <tr><th>Epoch</th><td>${p.EPOCH_ || "-"}</td></tr>
            <tr><th>Group</th><td>${p.GROUP__ || "-"}</td></tr>
            <tr><th>Formation</th><td>${p.FORMATION_ || "-"}</td></tr>
            <tr><th>Member</th><td>${p.MEMBER_ || "-"}</td></tr>
            <tr><th>Original Name</th><td>${p.ORIGINAL_NAME || "-"}</td></tr>
            <tr><th>Rock Class</th><td>${p.ROCK_CLASS_ || "-"}</td></tr>
            <tr><th>Rock Name</th><td>${p.ROCK_NAME_ || "-"}</td></tr>
        </table>
    `;
        layer.bindPopup(popupContent);
    }

})


const faultLayer = L.geoJSON(fault, {
    style: function () {
        return {
            color: 'black',
            weight: 1.5,
            opacity: 0.8
        };
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties;
        let tableRows = "";

        // Loop through all properties ending in "_"
        for (const key in p) {
            if (p.hasOwnProperty(key) && key.endsWith("_")) {
                tableRows += `
                    <tr>
                        <th style="text-align:left; padding: 4px; background-color:#f8f8f8;">${key}</th>
                        <td style="padding: 4px;">${p[key] !== -9999 && p[key] !== "" ? p[key] : "-"}</td>
                    </tr>
                `;
            }
        }

        const popupContent = `
            <div style="font-family: sans-serif; font-size: 13px;">
                <table style="width:100%; border-collapse: collapse; border: 1px solid #ccc;">
                    ${tableRows}
                </table>
            </div>
        `;
        layer.bindPopup(popupContent);
    }
})





// Load MT and seam data
var mtLayer_BatCircle = createMTLayer(mt_BatCircle, '#4daf4a', 'MT_BatCircle');
var mtLayer_2024 = createMTLayer(mt_2024, '#377eb8', 'MT_2025');
var mtLayer_2026 = createMTLayer(mt_2026, '#CD1C18', 'MT_2026');


const afmagLayer = L.geoJSON(AFMAG_area, {
    style: {
        color: '#9b59b6',
        weight: 3,
    },
    onEachFeature: function (feature, layer) {
        layer.bindPopup(`<b>Name:</b> ${feature.properties.name}<br>`);
    }
})

const sAEMLayer = L.geoJSON(sAEM_patches, {
    style: {
        color: 'black',
        weight: 1,
        opacity: 0.9,
        fillopacity: 0.1,

    },
    onEachFeature: function (feature, layer) {
        layer.bindPopup(`<b>Name:</b> ${feature.properties.name}<br>`);
    }
})

// Load CSEM data
const csemIpRxLayer = L.geoJSON(CSEM_3D_IP_RX, {
    pointToLayer: function (_feature, latlng) {
        return L.marker(latlng, {
            icon: L.divIcon({
                className: '',
                html: '<div style="color:#e67e22; font-size:16px; line-height:1; text-shadow:0 0 2px rgba(0,0,0,0.6); margin:-8px 0 0 -5px;">★</div>',
                iconSize: [16, 16],
                iconAnchor: [8, 8]
            })
        });
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties;
        layer.bindPopup(`
            <b>Name:</b> ${p.name || '-'}<br>
            <b>Easting:</b> ${p.easting || '-'}<br>
            <b>Northing:</b> ${p.northing || '-'}<br>
            <b>Elevation:</b> ${p.elev || '-'}<br>
            ${p.comments ? `<b>Comments:</b> ${p.comments}<br>` : ''}
        `);
    }
});

const csemIpTxLayer = L.geoJSON(CSEM_3D_IP_TXelectrodes, {
    pointToLayer: function (_feature, latlng) {
        return L.marker(latlng, {
            icon: L.divIcon({
                className: '',
                html: '<div style="color:#8e44ad; font-size:16px; line-height:1; text-shadow:0 0 2px rgba(0,0,0,0.6); margin:-8px 0 0 -5px;">★</div>',
                iconSize: [16, 16],
                iconAnchor: [8, 8]
            })
        });
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties;
        layer.bindPopup(`
            <b>Name:</b> ${p.name || '-'}<br>
            <b>Easting:</b> ${p.easting || '-'}<br>
            <b>Northing:</b> ${p.northing || '-'}<br>
            <b>Elevation:</b> ${p.elev || '-'}<br>
            ${p.comments ? `<b>Comments:</b> ${p.comments}<br>` : ''}
        `);
    }
});

const extremRxLayer = L.geoJSON(ExtrEM_CSEM_Rx, {
    pointToLayer: function (_feature, latlng) {
        return L.marker(latlng, {
            icon: L.divIcon({
                className: '',
                html: '<div style="color:#e91e63; font-size:16px; line-height:1; text-shadow:0 0 2px rgba(0,0,0,0.6); margin:-8px 0 0 -5px;">★</div>',
                iconSize: [16, 16],
                iconAnchor: [8, 8]
            })
        });
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties;
        layer.bindPopup(`
            <b>Name:</b> ${p.Name || '-'}<br>
            <b>ID:</b> ${p.id || '-'}<br>
            <b>Distance:</b> ${p.distance || '-'}<br>
            <b>Angle:</b> ${p.angle || '-'}<br>
        `);
    }
});

const extremTxLayer = L.geoJSON(ExtrEM_CSEM_TxLines, {
    style: {
        color: '#c0392b',
        weight: 3,
        opacity: 0.9
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties;
        layer.bindPopup(`
            <b>Name:</b> ${p.Name || '-'}<br>
            <b>ID:</b> ${p.id || '-'}<br>
            <b>Length:</b> ${p.length || '-'}<br>
            <b>Gates:</b> ${p.Gates || '-'}<br>
        `);
    }
});

// Load seismice data
var seismicUCLayer = createSeismicLayer(seismic_UC, {
    color: '#222',
    size: 8
});

var seismicBbLayer = createSeismicLayer(seismic_BroadBand, {
    color: '#222',
    size: 14
});

var seismicL100Layer = createSeismicPathLayer(seismic_CDP_L100, {
    color: '#000'
});

var seismicL200Layer = createSeismicPathLayer(seismic_CDP_L200, {
    color: '#000'
});

// Background reference data. These layers intentionally contain locations and a
// small set of identifying fields only; the full source datasets remain outside
// the WebGIS project.
const backgroundDataLocations = {
    boreholes: 'GTK_BASIC_LISENCE_DATA/DRILLING_DATA_PRODUCT/bedrock_drilling/bedrock_drilling.gdb',
    mineralDeposits: 'GTK_BASIC_LISENCE_DATA/Mineral_deposits/mineral_deposit_finland.gdb',
    skyTem: 'Latitude66_data/Lat66_Data_for_ConsortiumPartners/Airborne/H camp SkyTEM/Planning/North KSB SkyTEM Flight Coverage WGS84/North KSB SkyTEM Flight Coverage WGS84 v2.shp',
    vtem: 'Latitude66_data/Lat66_Data_for_ConsortiumPartners/Airborne/KSB_VTEM__DragonMining_EPSG_3067',
    gtkAirborne: 'Latitude66_data/Lat66_Data_for_ConsortiumPartners/Airborne/OKU_GTK aero EM - Polar Mining Oy EM MAG VLF maps 2003',
    ipElectrodes: 'Latitude66_data/Lat66_Data_for_ConsortiumPartners/Ground/IP Data/K-campN_IP_2DIP_2021-10_GRM/Products/K2K6_2DIP_electrode_locations.shp'
};

const boreholeLocationLayer = L.geoJSON(null, {
    attribution: 'Background data &copy; Geological Survey of Finland (GTK)',
    pointToLayer: function (_feature, latlng) {
        return L.marker(latlng, {
            icon: backgroundSymbolIcon('symbol-borehole', '&times;', 'Borehole')
        });
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties || {};
        layer.bindPopup(backgroundPopup('Borehole', [
            ['Hole ID', p.HOLE_ID],
            ['Year', p.DRILLING_YEAR],
            ['Length', formatValue(p.HOLE_LENGTH, ' m')],
            ['Target', p.TARGET_NAME],
            ['Location', p.LOCATION],
            ['Organisation', p.ORGANIZATION],
            ['Data location', backgroundDataLocations.boreholes]
        ]));
    }
});

const mineralDepositLocationLayer = L.geoJSON(null, {
    attribution: 'Background data &copy; Geological Survey of Finland (GTK)',
    pointToLayer: function (_feature, latlng) {
        return L.marker(latlng, {
            icon: backgroundSymbolIcon('symbol-deposit', '&#9660;', 'Mineral deposit')
        });
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties || {};
        layer.bindPopup(backgroundPopup('Mineral deposit', [
            ['Name', p.Name],
            ['Commodity', p.Commodity],
            ['Status', p.Mine_status],
            ['Occurrence', p.Ocurrence_type],
            ['Data location', backgroundDataLocations.mineralDeposits]
        ]));
    }
});

const skyTemCoverageLayer = L.geoJSON(null, {
    attribution: 'SkyTEM survey &copy; Latitude 66 Cobalt',
    style: {
        color: '#087f8c',
        weight: 2,
        dashArray: '7 5',
        fillColor: '#41b3a3',
        fillOpacity: 0.12
    },
    onEachFeature: function (_feature, layer) {
        layer.bindPopup(backgroundPopup('SkyTEM survey', [
            ['Dataset', 'North KSB SkyTEM survey'],
            ['Content', 'Survey footprint only'],
            ['Data location', backgroundDataLocations.skyTem]
        ]));
    }
});

const vtemFootprintLayer = L.geoJSON(null, {
    attribution: 'KSB VTEM survey archive &copy; Dragon Mining',
    style: {
        color: '#6d28d9',
        weight: 2,
        dashArray: '3 5',
        fillColor: '#8b5cf6',
        fillOpacity: 0.1
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties || {};
        layer.bindPopup(backgroundPopup('VTEM survey', [
            ['Dataset', p.survey],
            ['Block', p.block],
            ['Content', p.content],
            ['Data location', backgroundDataLocations.vtem]
        ]));
    }
});

const gtkAirborneFootprintLayer = L.geoJSON(null, {
    attribution: 'Airborne survey archive &copy; Geological Survey of Finland (GTK)',
    style: {
        color: '#c2410c',
        weight: 2,
        dashArray: '9 4',
        fillColor: '#f97316',
        fillOpacity: 0.08
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties || {};
        layer.bindPopup(backgroundPopup('GTK airborne survey', [
            ['Dataset', p.survey],
            ['Block', p.block],
            ['Year', p.year],
            ['Content', p.content],
            ['Data location', backgroundDataLocations.gtkAirborne]
        ]));
    }
});

const ipElectrodeLocationLayer = L.geoJSON(null, {
    attribution: 'Ground IP survey locations &copy; Latitude 66 Cobalt',
    pointToLayer: function (_feature, latlng) {
        return L.marker(latlng, {
            icon: backgroundSymbolIcon('symbol-ip', '+', 'Ground IP electrode')
        });
    },
    onEachFeature: function (feature, layer) {
        const p = feature.properties || {};
        layer.bindPopup(backgroundPopup('Ground IP electrode', [
            ['Station ID', p.ID],
            ['Survey layer', p.layer],
            ['Data location', backgroundDataLocations.ipElectrodes]
        ]));
    }
});

loadBackgroundLayer('data/background_boreholes.geojson', boreholeLocationLayer, 'borehole locations');
loadBackgroundLayer('data/geology_mineral_deposits.geojson', mineralDepositLocationLayer, 'mineral deposits');
loadBackgroundLayer('data/background_skytem_coverage.geojson', skyTemCoverageLayer, 'SkyTEM survey');
loadBackgroundLayer('data/background_vtem_footprints.geojson', vtemFootprintLayer, 'VTEM survey footprints');
loadBackgroundLayer('data/background_gtk_airborne_footprints.geojson', gtkAirborneFootprintLayer, 'GTK airborne survey footprints');
loadBackgroundLayer('data/background_ip_electrodes.geojson', ipElectrodeLocationLayer, 'ground IP locations');


var baseLayers = []; // (optional)

var groupedOverlays = [
    {
        group: "Airborne EM",
        collapsed: false,
        layers: [
            {
                name: "<span class='legend-rect rect-afmag'></span> AFMAG<i class='fa fa-info-circle metadata-info-icon' data-layer='AFMAG' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>",
                layer: afmagLayer,
                active: true,
            },
            {
                name: "<span class='legend-rect rect-sAEM'></span> sAEM<i class='fa fa-info-circle metadata-info-icon' data-layer='sAEM' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>",
                layer: sAEMLayer,
                active: true,
            },
        ]
    },
    {
        group: "Magnetotelluric",
        collapsed: false,
        layers: [
            {
                name: "<span class='legend-dot dot-batCircle'></span> BatCircle<i class='fa fa-info-circle metadata-info-icon' data-layer='MT_BatCircle' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(mtLayer_BatCircle),
                layer: mtLayer_BatCircle,
                active: true,
            },
            {
                name: "<span class='legend-dot dot-2024'></span> 2025<i class='fa fa-info-circle metadata-info-icon' data-layer='MT_2024' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(mtLayer_2024),
                layer: mtLayer_2024,
                active: true,
            },
            {
                name: "<span class='legend-dot dot-2026'></span>  2026<i class='fa fa-info-circle metadata-info-icon' data-layer='MT_2026' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(mtLayer_2026),
                layer: mtLayer_2026,
                active: true,
            },
        ]
    },
    {
        group: "CSEM",
        collapsed: false,
        layers: [
            {
                name: "<span style='color:#e67e22; font-size:14px; margin-right:5px;'>★</span> 3D IP Receivers<i class='fa fa-info-circle metadata-info-icon' data-layer='3D IP Receivers' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(csemIpRxLayer),
                layer: csemIpRxLayer,
                active: false,
            },
            {
                name: "<span style='color:#8e44ad; font-size:14px; margin-right:5px;'>★</span> 3D IP TX Electrodes<i class='fa fa-info-circle metadata-info-icon' data-layer='3D IP TX Electrodes' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(csemIpTxLayer),
                layer: csemIpTxLayer,
                active: false,
            },
            {
                name: "<span style='color:#e91e63; font-size:14px; margin-right:5px;'>★</span> ExtrEM Receivers<i class='fa fa-info-circle metadata-info-icon' data-layer='ExtrEM Receivers' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(extremRxLayer),
                layer: extremRxLayer,
                active: true,
            },
            {
                name: "<svg width='18' height='10' style='vertical-align:middle; margin-right:5px;'><line x1='0' y1='5' x2='18' y2='5' stroke='#c0392b' stroke-width='3'/></svg> ExtrEM TX Lines<i class='fa fa-info-circle metadata-info-icon' data-layer='ExtrEM TX Lines' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(extremTxLayer),
                layer: extremTxLayer,
                active: true,
            },
        ]
    },
    {
        group: "Seismic",
        collapsed: false,
        layers: [
            {
                name: "<span class='legend-tri tri-seis'></span> UC<i class='fa fa-info-circle metadata-info-icon' data-layer='UC' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(seismicUCLayer),
                layer: seismicUCLayer,
                active: false,
            },
            {
                name: "<span class='legend-tri tri-seis'></span> Broadband<i class='fa fa-info-circle metadata-info-icon' data-layer='Broadband' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(seismicBbLayer),
                layer: seismicBbLayer,
                active: false,
            },
            {
                name: "<svg width='18' height='10' style='vertical-align:middle; margin-right:5px;'><line x1='0' y1='5' x2='18' y2='5' stroke='#000' stroke-width='3'/></svg> L100 (Reflection)<i class='fa fa-info-circle metadata-info-icon' data-layer='L100' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(seismicL100Layer),
                layer: seismicL100Layer,
                active: false,
            },
            {
                name: "<svg width='18' height='10' style='vertical-align:middle; margin-right:5px;'><line x1='0' y1='5' x2='18' y2='5' stroke='#000' stroke-width='3'/></svg> L200 (Reflection)<i class='fa fa-info-circle metadata-info-icon' data-layer='L200' style='cursor: pointer; margin-left: 5px; color: #666; font-size: 14px;' title='Click for metadata'></i>" + featureCountBadge(seismicL200Layer),
                layer: seismicL200Layer,
                active: false,
            },
        ]
    },
    {
        group: "Background Data",
        collapsed: false,
        layers: [
            {
                name: "<span class='background-legend-symbol symbol-borehole' aria-hidden='true'>&times;</span> Borehole locations <span class='background-count'>1,806</span>",
                layer: boreholeLocationLayer,
                active: false
            },
            {
                name: "<span class='background-legend-symbol symbol-deposit' aria-hidden='true'>&#9660;</span> Mineral deposits <span class='background-count'>101</span>",
                layer: mineralDepositLocationLayer,
                active: false
            },
            {
                name: "<span class='legend-area area-background-skytem'></span> SkyTEM",
                layer: skyTemCoverageLayer,
                active: false
            },
            {
                name: "<span class='legend-area area-background-vtem'></span> VTEM",
                layer: vtemFootprintLayer,
                active: false
            },
            {
                name: "<span class='legend-area area-background-gtk-airborne'></span> GTK airborne EM/MAG/VLF",
                layer: gtkAirborneFootprintLayer,
                active: false
            },
            {
                name: "<span class='background-legend-symbol symbol-ip' aria-hidden='true'>+</span> Ground IP electrodes <span class='background-count'>134</span>",
                layer: ipElectrodeLocationLayer,
                active: false
            }
        ]
    },
    {
        group: "Geology",
        collapsed: false,
        layers: [
            { name: "Geology", layer: geologyLayer },
            { name: "Faults" + featureCountBadge(faultLayer), layer: faultLayer }
        ]
    },
    {
        group: "Infrastructure",
        collapsed: false,
        layers: [
            { name: "Major powerline" + featureCountBadge(majorLayer), layer: majorLayer },
            { name: "Minor powerline" + featureCountBadge(minorLayer), layer: minorLayer }
        ]
    },
    {
        group: "Cadastre",
        collapsed: false,
        layers: [
            { name: "Cadastre boundary", layer: kiinteistojaotusLayer },
            { name: "Cadastre codes", layer: kiinteistotunnuksetLayer }
        ]
    }
];

L.control.panelLayers(baseLayers, groupedOverlays, {
    // compact: true, // true = collapsed groups by default
    collapsibleGroups: true,
    selectorGroup: true,
    position: 'topright'
}).addTo(map);


// Functions section 
function featureCountBadge(layer) {
    const count = layer && typeof layer.getLayers === 'function'
        ? layer.getLayers().length
        : 0;
    return ` <span class="background-count">${count.toLocaleString('en-US')}</span>`;
}

function backgroundSymbolIcon(symbolClass, symbol, label) {
    return L.divIcon({
        className: 'background-marker-host',
        html: `<span class="background-map-symbol ${symbolClass}" role="img" aria-label="${escapeHtml(label)}">${symbol}</span>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        popupAnchor: [0, -8]
    });
}

function loadBackgroundLayer(url, targetLayer, label) {
    fetch(url)
        .then(function (response) {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
        })
        .then(function (geojson) {
            targetLayer.addData(geojson);
        })
        .catch(function (error) {
            console.error(`Could not load ${label}:`, error);
            notification.alert('Background data', `Could not load ${label}`);
        });
}

function backgroundPopup(title, rows) {
    const body = rows
        .filter(function (row) {
            return row[1] !== undefined && row[1] !== null && row[1] !== '';
        })
        .map(function (row) {
            return `<tr><th>${escapeHtml(row[0])}</th><td>${escapeHtml(row[1])}</td></tr>`;
        })
        .join('');

    return `<div class="background-popup"><strong>${escapeHtml(title)}</strong><table>${body}</table></div>`;
}

function formatValue(value, suffix) {
    if (value === undefined || value === null || value === '') return '';
    return `${value}${suffix || ''}`;
}

function escapeHtml(value) {
    return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function createMTLayer(data, color, layerName) {
    return L.geoJson(data, {
        pointToLayer: function (feature, latlng) {
            return L.circleMarker(latlng, {
                radius: 4,
                fillColor: color,
                color: '#000',
                weight: 1,
                opacity: 1,
                fillOpacity: 0.9
            });
        },
        onEachFeature: function (feature, layer) {
            let popupContent = "";
            const name = feature.properties.name || "";

            // ✅ Match note from stationNotes by checking if any key is in name
            let matchedNote = null;
            // console.log("Feature name:", feature.properties.name);
            // console.log("Station notes keys:", Object.keys(stationNotes));
            for (const code in stationNotes) {
                // console.log(stationNotes)
                if (name.includes(code)) {
                    matchedNote = stationNotes[code];
                    break;
                }
            }

            // Build popup
            if (name) {
                popupContent += `<b>Name:</b> ${name}<br>`;
            }
            if (matchedNote) {
                popupContent += `<b>Note:</b> ${matchedNote}<br>`;
            }

            // Add impedance curve image for all MT sites if file exists
            if (name) {
                popupContent += `<div style="margin-top: 10px;" class="impedance-container" data-site="${name}">
                    <img src="data/TFS/${name}.png" class="impedance-img" style="width: 100%; max-width: 5000px; border-radius: 4px; display: none;">
                    <span class="impedance-msg" style="display: block; font-style: italic; color: #666;">Loading...</span>
                </div>`;
            }

            // MT popups are deliberately persistent and independent so several
            // stations can be compared at once. They close only via their X.
            layer.bindPopup(popupContent, {
                maxWidth: 1200,
                autoClose: false,
                closeOnClick: false,
                closeButton: true
            });

            // ✅ Add label only to MT_C
            // if (layerName === 'MT_C' && name) {
            //     const tooltip = L.tooltip({
            //         permanent: true,
            //         direction: 'top',
            //         className: 'mt-label'
            //     })
            //         .setContent(name)
            //         .setLatLng(layer.getLatLng())
            //         .addTo(map);

            //     mtCTooltips.push(tooltip);
            // }
        }
    });
}

function createSeismicLayer(data, options = {}) {

    const {
        color = '#000',
        size = 12
    } = options;

    return L.geoJson(data, {

        pointToLayer: function (feature, latlng) {

            // Allow feature-based size override
            const featureSize = feature.properties.size || size;

            return L.marker(latlng, {
                icon: L.divIcon({
                    className: '',
                    html: `
                        <div class="seismic-triangle"
                             style="
                                border-left:${featureSize / 2}px solid transparent;
                                border-right:${featureSize / 2}px solid transparent;
                                border-top:${featureSize}px solid ${color};
                             ">
                        </div>
                    `,
                    iconSize: [featureSize, featureSize]
                })
            });
        },

        onEachFeature: function (feature, layer) {

            let popupContent = "";

            if (feature.properties.name) {
                popupContent += `<b>Seismic Station:</b> ${feature.properties.name}<br>`;
            }

            if (feature.properties.magnitude) {
                popupContent += `<b>Magnitude:</b> ${feature.properties.magnitude}<br>`;
            }

            layer.bindPopup(popupContent);
        }
    });
}

function createSeismicPathLayer(data, options = {}) {
    const { color = '#000' } = options;

    return L.geoJSON(data, {
        style: {
            color: color,
            weight: 3,
            opacity: 0.9
        },
        onEachFeature: function (feature, layer) {
            const properties = feature.properties || {};
            layer.bindPopup(`<b>Seismic line:</b> ${properties.name || '-'}`);
        }
    });
}
