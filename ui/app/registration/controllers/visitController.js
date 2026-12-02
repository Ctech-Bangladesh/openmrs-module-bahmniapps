'use strict';

angular.module('bahmni.registration')
    .controller('VisitController', ['$window', '$http', '$scope', '$rootScope', '$state', '$bahmniCookieStore', 'patientService', 'encounterService', '$stateParams', 'spinner', '$timeout', '$q', 'appService', 'openmrsPatientMapper', 'contextChangeHandler', 'messagingService', 'sessionService', 'visitService', '$location', '$translate',
        'auditLogService', 'formService',
        function ($window, $http, $scope, $rootScope, $state, $bahmniCookieStore, patientService, encounterService, $stateParams, spinner, $timeout, $q, appService, openmrsPatientMapper, contextChangeHandler, messagingService, sessionService, visitService, $location, $translate, auditLogService, formService) {
            var vm = this;
            var patientUuid = $stateParams.patientUuid;
            var extensions = appService.getAppDescriptor().getExtensions("org.bahmni.registration.conceptSetGroup.observations", "config");
            var formExtensions = appService.getAppDescriptor().getExtensions("org.bahmni.registration.conceptSetGroup.observations", "forms");
            var locationUuid = sessionService.getLoginLocationUuid();
            var selectedProvider = $rootScope.currentProvider;
            var regEncounterTypeUuid = $rootScope.regEncounterConfiguration.encounterTypes[Bahmni.Registration.Constants.registrationEncounterType];
            var visitLocationUuid = $rootScope.visitLocation;
            var redirectToDashboard = false;
            $scope.enableDashboardRedirect = _.some($rootScope.currentUser.privileges, {name: "app:clinical"}) && (appService.getAppDescriptor().getConfigValue("enableDashboardRedirect") || Bahmni.Registration.Constants.enableDashboardRedirect);

            // UHC helpers -------------------------------------------------------------------------
            var isQueueManagementEnabled = function () {
                var queueManagement = appService.getAppDescriptor().getConfigValue("queueManagement");
                return !!(queueManagement && queueManagement.willUse === true);
            };
            var isEmergencyLocation = function () {
                var location = $bahmniCookieStore.get(Bahmni.Common.Constants.locationCookieName);
                return !!(location && location.name && _.includes(location.name.toLowerCase(), 'emergency'));
            };
            var isEmergencyRoomObs = function (obs) {
                return _.includes(obs.formFieldPath || '', 'Emergency');
            };
            var setTicketButtons = function () {
                var roomObs = _.filter($scope.observations || [], {conceptNameToDisplay: 'Opd Consultation Room'});
                var emergency = isEmergencyLocation();
                $scope.emergencyTicketButton = emergency && _.some(roomObs, isEmergencyRoomObs);
                $scope.opdTicketButton = !emergency && _.some(roomObs, function (obs) {
                    return !isEmergencyRoomObs(obs);
                });
            };
            // "reprint" print options are offered only to users with the "System Developer" role
            var loadReprintAccess = function () {
                $scope.reprint = false;
                var userUuid = $rootScope.currentUser && $rootScope.currentUser.uuid;
                if (!userUuid) {
                    return;
                }
                $http.get(Bahmni.Common.Constants.RESTWS_V1 + '/user/' + userUuid, {
                    params: {v: "custom:(uuid,roles:(name))"},
                    withCredentials: true,
                    silentError: true
                }).then(function (response) {
                    $scope.reprint = _.some(response.data && response.data.roles, {name: "System Developer"});
                }).catch(function () {
                    $scope.reprint = false;
                });
            };
            // --------------------------------------------------------------------------------------

            var getPatient = function () {
                var deferred = $q.defer();
                patientService.get(patientUuid).then(function (openMRSPatient) {
                    deferred.resolve(openMRSPatient);
                    $scope.patient = openmrsPatientMapper.map(openMRSPatient);
                    $scope.patient.name = openMRSPatient.patient.person.names[0].display;
                    $scope.patient.uuid = openMRSPatient.patient.uuid;
                });
                return deferred.promise;
            };

            var getActiveEncounter = function () {
                var deferred = $q.defer();
                encounterService.find({
                    "patientUuid": patientUuid,
                    "providerUuids": !_.isEmpty($scope.currentProvider.uuid) ? [$scope.currentProvider.uuid] : null,
                    "includeAll": false,
                    locationUuid: locationUuid,
                    encounterTypeUuids: [regEncounterTypeUuid]
                }).then(function (response) {
                    deferred.resolve(response);
                    $scope.encounterUuid = response.data.encounterUuid;
                    $scope.observations = response.data.observations;
                    var visitDetails = _.find($scope.observations, {conceptNameToDisplay: "Visit Details"});
                    $scope.admissionFromAccess = _.filter(visitDetails && visitDetails.groupMembers, function (obs) {
                        return _.includes(["Paid", "Free", "IPD Admission"], obs.valueAsString);
                    });
                    loadReprintAccess();
                });
                return deferred.promise;
            };

            var getAllForms = function () {
                var deferred = $q.defer();
                formService.getFormList($scope.encounterUuid)
                    .then(function (response) {
                        $scope.conceptSets = extensions.map(function (extension) {
                            return new Bahmni.ConceptSet.ConceptSetSection(extension, $rootScope.currentUser, {}, [], {});
                        });

                        $scope.observationForms = getObservationForms(formExtensions, response.data);
                        $scope.conceptSets = $scope.conceptSets.concat($scope.observationForms);
                        // UHC: only the room form matching the login location (emergency / OPD) is offered
                        var hiddenRoomForm = isEmergencyLocation() ? "Room To Assign" : "Room To Assign Emergency";
                        $scope.conceptSets = _.filter($scope.conceptSets, function (conceptSet) {
                            return conceptSet.conceptName !== hiddenRoomForm;
                        });
                        setTicketButtons();
                        $scope.availableConceptSets = $scope.conceptSets.filter(function (conceptSet) {
                            return conceptSet.isAvailable($scope.context);
                        });
                        deferred.resolve(response.data);
                    });
                return deferred.promise;
            };

            $scope.hideFields = appService.getAppDescriptor().getConfigValue("hideFields");

            $scope.back = function () {
                $state.go('patient.edit');
            };

            $scope.updatePatientImage = function (image) {
                var updateImagePromise = patientService.updateImage($scope.patient.uuid, image.replace("data:image/jpeg;base64,", ""));
                spinner.forPromise(updateImagePromise);
                return updateImagePromise;
            };

            var save = function () {
                $scope.encounter = {
                    patientUuid: $scope.patient.uuid,
                    locationUuid: locationUuid,
                    encounterTypeUuid: regEncounterTypeUuid,
                    orders: [],
                    drugOrders: [],
                    extensions: {}
                };

                $bahmniCookieStore.put(Bahmni.Common.Constants.grantProviderAccessDataCookieName, selectedProvider, {
                    path: '/',
                    expires: 1
                });

                $scope.encounter.observations = $scope.observations;
                $scope.encounter.observations = new Bahmni.Common.Domain.ObservationFilter().filter($scope.encounter.observations);

                addFormObservations($scope.encounter.observations);

                var createPromise = encounterService.create($scope.encounter);
                spinner.forPromise(createPromise);
                return createPromise.then(function (response) {
                    var messageParams = {
                        encounterUuid: response.data.encounterUuid,
                        encounterType: response.data.encounterType
                    };
                    auditLogService.log(patientUuid, 'EDIT_ENCOUNTER', messageParams, 'MODULE_LABEL_REGISTRATION_KEY');
                    var visitType, visitTypeUuid;
                    visitTypeUuid = response.data.visitTypeUuid;
                    visitService.getVisitType().then(function (response) {
                        visitType = _.find(response.data.results, function (type) {
                            if (type.uuid === visitTypeUuid) {
                                return type;
                            }
                        });
                    });
                });
            };

            var isUserPrivilegedToCloseVisit = function () {
                var applicablePrivs = [Bahmni.Common.Constants.closeVisitPrivilege, Bahmni.Common.Constants.deleteVisitsPrivilege];
                var userPrivs = _.map($rootScope.currentUser.privileges, function (privilege) {
                    return privilege.name;
                });
                return _.some(userPrivs, function (privName) {
                    return _.includes(applicablePrivs, privName);
                });
            };

            var searchActiveVisitsPromise = function () {
                return visitService.search({
                    patient: patientUuid, includeInactive: false, v: "custom:(uuid,location:(uuid))"
                }).then(function (response) {
                    var results = response.data.results;
                    var activeVisitForCurrentLoginLocation;
                    if (results) {
                        activeVisitForCurrentLoginLocation = _.filter(results, function (result) {
                            return result.location.uuid === visitLocationUuid;
                        });
                    }

                    var hasActiveVisit = activeVisitForCurrentLoginLocation.length > 0;
                    vm.visitUuid = hasActiveVisit ? activeVisitForCurrentLoginLocation[0].uuid : "";
                    $scope.canCloseVisit = isUserPrivilegedToCloseVisit() && hasActiveVisit;
                });
            };

            $scope.closeVisitIfDischarged = function () {
                visitService.getVisitSummary(vm.visitUuid).then(function (response) {
                    var visitSummary = response.data;
                    if (visitSummary.admissionDetails && !visitSummary.dischargeDetails) {
                        messagingService.showMessage("error", 'REGISTRATION_VISIT_CANNOT_BE_CLOSED');
                        var messageParams = { visitUuid: vm.visitUuid, visitType: visitSummary.visitType };
                        auditLogService.log(patientUuid, 'CLOSE_VISIT_FAILED', messageParams, 'MODULE_LABEL_REGISTRATION_KEY');
                    } else {
                        closeVisit(visitSummary.visitType);
                    }
                });
            };

            var closeVisit = function (visitType) {
                var confirmed = $window.confirm($translate.instant("REGISTRATION_CONFIRM_CLOSE_VISIT"));
                if (confirmed) {
                    visitService.endVisit(vm.visitUuid).then(function () {
                        $location.url(Bahmni.Registration.Constants.patientSearchURL);
                        var messageParams = { visitUuid: vm.visitUuid, visitType: visitType };
                        auditLogService.log(patientUuid, 'CLOSE_VISIT', messageParams, 'MODULE_LABEL_REGISTRATION_KEY');
                    });
                }
            };
            $scope.getTranslatedPrimaryIdentifierInVisit = function (primaryIdentifierName) {
                var translatedName = Bahmni.Common.Util.TranslationUtil.translateAttribute(primaryIdentifierName, Bahmni.Common.Constants.registration, $translate);
                return translatedName;
            };
            $scope.getMessage = function () {
                return $scope.message;
            };

            var isObservationFormValid = function () {
                var opdRoomConfig = appService.getAppDescriptor().getConfigValue("opdRoom");
                var valid = true;
                var roomSelected = false;
                // UHC: the room form of the other location type is not shown, so it is not validated or saved
                var hiddenRoomForm = isEmergencyLocation() ? "Room To Assign" : "Room To Assign Emergency";
                $scope.observationForms = _.filter($scope.observationForms, function (observationForm) {
                    return observationForm.conceptName !== hiddenRoomForm;
                });
                _.each($scope.observationForms, function (observationForm) {
                    if (observationForm.component) {
                        var value = observationForm.component.getValue();
                        if (valid && value.errors) {
                            messagingService.showMessage('error', "{{'REGISTRATION_FORM_ERRORS_MESSAGE_KEY' | translate }}");
                            valid = false;
                        }
                        if (opdRoomConfig && opdRoomConfig.conceptName) {
                            _.each(value.observations, function (obs) {
                                if (obs.concept && _.includes(obs.concept.name, opdRoomConfig.conceptName) && obs.value !== undefined && obs.value !== null && !obs.voided) {
                                    roomSelected = true;
                                }
                            });
                        }
                    }
                });
                // UHC: "opdRoom": {"isMandatory": true, "conceptName": "..."} makes the consultation room compulsory
                if (valid && opdRoomConfig && opdRoomConfig.isMandatory && !roomSelected) {
                    messagingService.showMessage('error', "Please input Opd Consultation Room");
                    valid = false;
                }
                return valid;
            };

            var validate = function () {
                var isFormValidated = mandatoryValidate();
                var deferred = $q.defer();
                var contxChange = contextChangeHandler.execute();
                var allowContextChange = contxChange["allow"];
                var errorMessage;
                if (!isObservationFormValid()) {
                    deferred.reject("Some fields are not valid");
                    return deferred.promise;
                }
                if (!allowContextChange) {
                    errorMessage = contxChange["errorMessage"] ? contxChange["errorMessage"] : 'REGISTRATION_LABEL_CORRECT_ERRORS';
                    messagingService.showMessage('error', errorMessage);
                    deferred.reject("Some fields are not valid");
                    return deferred.promise;
                } else if (!isFormValidated) { // This ELSE IF condition is to be deleted later.
                    errorMessage = "REGISTRATION_LABEL_ENTER_MANDATORY_FIELDS";
                    messagingService.showMessage('error', errorMessage);
                    deferred.reject("Some fields are not valid");
                    return deferred.promise;
                } else {
                    deferred.resolve();
                    return deferred.promise;
                }
            };

            // Start :: Registration Page validation
            // To be deleted later - Hacky fix only for Registration Page
            var mandatoryConceptGroup = [];
            var mandatoryValidate = function () {
                conceptGroupValidation($scope.observations);
                return isValid(mandatoryConceptGroup);
            };

            var conceptGroupValidation = function (observations) {
                var concepts = _.filter(observations, function (observationNode) {
                    return isMandatoryConcept(observationNode);
                });
                if (!_.isEmpty(concepts)) {
                    mandatoryConceptGroup = _.union(mandatoryConceptGroup, concepts);
                }
            };
            var isMandatoryConcept = function (observation) {
                if (!_.isEmpty(observation.groupMembers)) {
                    conceptGroupValidation(observation.groupMembers);
                } else {
                    return observation.conceptUIConfig && observation.conceptUIConfig.required;
                }
            };
            var isValid = function (mandatoryConcepts) {
                var concept = mandatoryConcepts.filter(function (mandatoryConcept) {
                    if (mandatoryConcept.hasValue()) {
                        return false;
                    }
                    if (mandatoryConcept instanceof Bahmni.ConceptSet.Observation &&
                        mandatoryConcept.conceptUIConfig && mandatoryConcept.conceptUIConfig.multiSelect) {
                        return false;
                    }
                    if (mandatoryConcept.isMultiSelect) {
                        return _.isEmpty(mandatoryConcept.getValues());
                    }
                    return !mandatoryConcept.value;
                });
                return _.isEmpty(concept);
            };
            // End :: Registration Page validation
            // UHC: queue tokens need the hospital-only "queuemanagement" OpenMRS module. Nothing is called unless
            // the "queueManagement" config has willUse === true, and every failure is silent (the visit is already saved).
            var generateQueue = function (queueData) {
                return $http({
                    method: 'POST',
                    url: '/openmrs/module/queuemanagement/generate.form',
                    data: JSON.stringify(queueData),
                    headers: {'Content-Type': 'application/json'},
                    silentError: true
                });
            };
            var generateQueueForSavedRoom = function () {
                if (!isQueueManagementEnabled()) {
                    return;
                }
                $http.get(Bahmni.Common.Constants.RESTWS_V1 + "/bahmnicore/observations", {
                    params: {concept: "Opd Consultation Room", patientUuid: patientUuid, scope: "latest"},
                    withCredentials: true,
                    silentError: true
                }).then(function (response) {
                    var identifier = $scope.patient && $scope.patient.primaryIdentifier && $scope.patient.primaryIdentifier.identifier;
                    var today = new Date().toISOString().split("T")[0];
                    _.each(response.data, function (obs) {
                        var room = obs.complexData && obs.complexData.data;
                        if (identifier && room) {
                            generateQueue({
                                identifier: identifier,
                                visitroom: room.name,
                                roomId: room.id,
                                dateCreated: today
                            }).catch(angular.noop);
                        }
                    });
                }).catch(angular.noop);
            };

            var afterSave = function () {
                var forwardUrl = appService.getAppDescriptor().getConfigValue("afterVisitSaveForwardUrl");
                var dashboardUrl = appService.getAppDescriptor().getConfigValue("dashboardUrl") || Bahmni.Registration.Constants.dashboardUrl;
                if (forwardUrl != null) {
                    $window.location.href = appService.getAppDescriptor().formatUrl(forwardUrl, {'patientUuid': patientUuid});
                } else if (dashboardUrl != null && redirectToDashboard) {
                    $window.location.href = appService.getAppDescriptor().formatUrl(dashboardUrl, {'patientUuid': patientUuid});
                } else {
                    $state.transitionTo($state.current, $state.params, {
                        reload: true,
                        inherit: false,
                        notify: true
                    });
                }
                messagingService.showMessage('info', 'REGISTRATION_LABEL_SAVED');
                generateQueueForSavedRoom();
            };

            $scope.submit = function () {
                return validate().then(save).then(afterSave);
            };

            $scope.today = function () {
                return new Date();
            };

            $scope.disableFormSubmitOnEnter = function () {
                $('.visit-patient').find('input').keypress(function (e) {
                    if (e.which === 13) { // Enter key = keycode 13
                        return false;
                    }
                });
            };

            var getConceptSet = function () {
                var visitType = $scope.encounterConfig.getVisitTypeByUuid($scope.visitTypeUuid);
                $scope.context = { visitType: visitType, patient: $scope.patient };
            };

            var getObservationForms = function (extensions, observationsForms) {
                var forms = [];
                var observations = $scope.observations || [];
                _.each(extensions, function (ext) {
                    var options = ext.extensionParams || {};
                    var observationForm = _.find(observationsForms, function (form) {
                        return (form.formName === options.formName || form.name === options.formName);
                    });
                    if (observationForm) {
                        var formUuid = observationForm.formUuid || observationForm.uuid;
                        var formName = observationForm.name || observationForm.formName;
                        var formVersion = observationForm.version || observationForm.formVersion;
                        forms.push(new Bahmni.ObservationForm(formUuid, $rootScope.currentUser, formName, formVersion, observations, formName, ext));
                    }
                });
                return forms;
            };

            $scope.isFormTemplate = function (data) {
                return data.formUuid;
            };

            var addFormObservations = function (observations) {
                if ($scope.observationForms) {
                    _.remove(observations, function (observation) {
                        return observation.formNamespace;
                    });
                    _.each($scope.observationForms, function (observationForm) {
                        if (observationForm.component) {
                            var formObservations = observationForm.component.getValue();
                            _.each(formObservations.observations, function (obs) {
                                observations.push(obs);
                            });
                        }
                    });
                }
            };

            $scope.setDashboardRedirect = function () {
                redirectToDashboard = true;
                return validate().then(save).then(afterSave);
            };

            spinner.forPromise($q.all([getPatient(), getActiveEncounter(), searchActiveVisitsPromise()])
                .then(function () {
                    getAllForms().then(function () {
                        getConceptSet();
                    });
                }));
        }]);
